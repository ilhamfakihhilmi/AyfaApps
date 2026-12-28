import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import {
  hasAckedMicPrePrompt,
  isMediaRecorderSupported,
  markMicPrePromptAcked,
  markPreferAudioRecorder,
  prefersAudioRecorder,
} from '../lib/voiceAssist';
import {
  createAudioRecordSession,
  createSpeechSession,
  isSpeechRecognitionSupported,
} from '../lib/voiceTx';

function audioFileExt(mimeType) {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('wav')) return 'wav';
  return 'webm';
}

export function useSmartVoice({
  familyId,
  isOnline = true,
  onInterim,
  onTranscript,
  toast,
} = {}) {
  const [phase, setPhase] = useState('idle'); // idle | preprompt | listening | recording | transcribing | fallback-choice | blocked
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [blockedReason, setBlockedReason] = useState('');
  const [manualText, setManualText] = useState('');

  const speechRef = useRef(null);
  const recordRef = useRef(null);
  const onInterimRef = useRef(onInterim);
  const onTranscriptRef = useRef(onTranscript);
  const toastRef = useRef(toast);

  onInterimRef.current = onInterim;
  onTranscriptRef.current = onTranscript;
  toastRef.current = toast;

  const canRecordAudio = isMediaRecorderSupported() && Boolean(familyId) && isOnline;

  const stopActiveSessions = useCallback((mode = 'abort') => {
    if (speechRef.current) {
      if (mode === 'stop') speechRef.current.stop();
      else speechRef.current.abort();
      speechRef.current = null;
    }
    if (recordRef.current) {
      if (mode === 'stop') recordRef.current.stop();
      else recordRef.current.abort();
      recordRef.current = null;
    }
  }, []);

  const uploadAudioToGemini = useCallback(
    async (blob, mimeType) => {
      if (!familyId) {
        setPhase('blocked');
        setBlockedReason('unsupported');
        return;
      }
      setPhase('transcribing');
      try {
        const ext = audioFileExt(mimeType);
        const file = new File([blob], `voice-note.${ext}`, { type: mimeType || 'audio/webm' });
        const fd = new FormData();
        fd.append('audio', file);
        fd.append('mimeType', mimeType || 'audio/webm');
        fd.append('lang', 'id-ID');
        const res = await api.upload(`/families/${familyId}/ai/voice-transcribe`, fd);
        const transcript = String(res?.transcript || '').trim();
        if (!transcript) {
          throw new Error('Suara tidak terdengar jelas. Coba rekam ulang lebih dekat.');
        }
        setPhase('idle');
        setBlockedReason('');
        onTranscriptRef.current?.(transcript);
      } catch (err) {
        setPhase('fallback-choice');
        setBlockedReason('service-not-allowed');
        toastRef.current?.(err?.message || 'Gagal menulis ulang audio dengan Gemini.', 'error');
      }
    },
    [familyId]
  );

  const startAudioRecording = useCallback(() => {
    if (!isMediaRecorderSupported()) {
      setPhase('blocked');
      setBlockedReason('unsupported');
      return;
    }
    if (!familyId || !isOnline) {
      setPhase('blocked');
      setBlockedReason('service-not-allowed');
      toastRef.current?.('Rekam audio Gemini butuh koneksi internet aktif.', 'info');
      return;
    }
    stopActiveSessions('abort');
    setBlockedReason('');
    setRecordSeconds(0);
    const session = createAudioRecordSession({
      maxDurationMs: 30000,
      onStart: () => {
        setPhase('recording');
      },
      onTick: (secs) => setRecordSeconds(secs),
      onAudioReady: (blob, mimeType) => {
        recordRef.current = null;
        uploadAudioToGemini(blob, mimeType);
      },
      onError: (msg, code) => {
        recordRef.current = null;
        if (code === 'mic-denied') {
          setPhase('blocked');
          setBlockedReason('mic-denied');
          return;
        }
        setPhase('idle');
        toastRef.current?.(msg, 'error');
      },
      onEnd: () => {
        recordRef.current = null;
        setPhase((cur) => (cur === 'recording' ? 'idle' : cur));
      },
    });
    if (!session) {
      setPhase('blocked');
      setBlockedReason('unsupported');
      return;
    }
    recordRef.current = session;
    session.start();
  }, [familyId, isOnline, stopActiveSessions, uploadAudioToGemini]);

  const startSpeechRecognition = useCallback(() => {
    if (!isSpeechRecognitionSupported()) {
      if (isMediaRecorderSupported() && familyId && isOnline) {
        markPreferAudioRecorder(true);
        startAudioRecording();
        return;
      }
      setPhase('blocked');
      setBlockedReason('unsupported');
      return;
    }
    stopActiveSessions('abort');
    setBlockedReason('');
    let handledTerminalError = false;
    const session = createSpeechSession({
      lang: 'id-ID',
      onInterim: (txt) => onInterimRef.current?.(txt),
      onFinal: (txt) => {
        setPhase('idle');
        onTranscriptRef.current?.(txt);
      },
      onError: (msg, code) => {
        speechRef.current = null;
        if (code === 'service-not-allowed') {
          handledTerminalError = true;
          markPreferAudioRecorder(true);
          setBlockedReason('service-not-allowed');
          if (isMediaRecorderSupported() && familyId && isOnline) {
            setPhase('fallback-choice');
          } else {
            setPhase('blocked');
          }
          return;
        }
        if (code === 'not-allowed') {
          handledTerminalError = true;
          setBlockedReason('mic-denied');
          setPhase('blocked');
          return;
        }
        setPhase('idle');
        toastRef.current?.(msg, 'error');
      },
      onEnd: () => {
        speechRef.current = null;
        if (!handledTerminalError) {
          setPhase((cur) => (cur === 'listening' ? 'idle' : cur));
        }
      },
    });
    if (!session) return;
    speechRef.current = session;
    try {
      session.start();
      setPhase('listening');
    } catch {
      speechRef.current = null;
      if (isMediaRecorderSupported() && familyId && isOnline) {
        setPhase('fallback-choice');
        setBlockedReason('service-not-allowed');
      } else {
        setPhase('idle');
        toastRef.current?.('Gagal memulai mikrofon. Coba tekan Suara lagi.', 'error');
      }
    }
  }, [familyId, isOnline, startAudioRecording, stopActiveSessions]);

  const requestStart = useCallback(() => {
    if (!hasAckedMicPrePrompt()) {
      setPhase('preprompt');
      return;
    }
    if (prefersAudioRecorder() || !isSpeechRecognitionSupported()) {
      if (isMediaRecorderSupported() && familyId && isOnline) {
        startAudioRecording();
        return;
      }
      setPhase('blocked');
      setBlockedReason(isSpeechRecognitionSupported() ? 'service-not-allowed' : 'unsupported');
      return;
    }
    startSpeechRecognition();
  }, [familyId, isOnline, startAudioRecording, startSpeechRecognition]);

  const confirmPrePrompt = useCallback(() => {
    markMicPrePromptAcked();
    if (!isSpeechRecognitionSupported() || prefersAudioRecorder()) {
      startAudioRecording();
      return;
    }
    startSpeechRecognition();
  }, [startAudioRecording, startSpeechRecognition]);

  const dismissPrePrompt = useCallback(() => {
    setPhase('idle');
  }, []);

  const stop = useCallback(() => {
    if (recordRef.current) {
      stopActiveSessions('stop');
      return;
    }
    if (speechRef.current) {
      stopActiveSessions('stop');
      return;
    }
    setPhase('idle');
  }, [stopActiveSessions]);

  const cancel = useCallback(() => {
    stopActiveSessions('abort');
    setRecordSeconds(0);
    setBlockedReason('');
    setPhase('idle');
  }, [stopActiveSessions]);

  const retryPermission = useCallback(() => {
    markMicPrePromptAcked();
    if (prefersAudioRecorder() && isMediaRecorderSupported() && familyId && isOnline) {
      startAudioRecording();
      return;
    }
    startSpeechRecognition();
  }, [familyId, isOnline, startAudioRecording, startSpeechRecognition]);

  const submitManualText = useCallback(
    (override) => {
      const txt = String(override ?? manualText ?? '').trim();
      if (!txt) return;
      setManualText('');
      setBlockedReason('');
      setPhase('idle');
      onTranscriptRef.current?.(txt);
    },
    [manualText]
  );

  useEffect(() => () => stopActiveSessions('abort'), [stopActiveSessions]);

  return {
    phase,
    isListening: phase === 'listening',
    isRecording: phase === 'recording',
    isTranscribing: phase === 'transcribing',
    isActive: phase === 'listening' || phase === 'recording',
    recordSeconds,
    blockedReason,
    manualText,
    setManualText,
    canRecordAudio,
    requestStart,
    confirmPrePrompt,
    dismissPrePrompt,
    startAudioRecording,
    stop,
    cancel,
    retryPermission,
    submitManualText,
  };
}
