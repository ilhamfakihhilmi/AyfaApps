import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronDown, ChevronUp, Copy, RefreshCw, Smartphone } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { api } from '../../lib/api';
import { requestPushNotificationPermission } from '../../lib/firebase';
import { Badge, Button, Card } from '../../components/UI';
import { Input, Textarea } from '../../components/FormFields';

function isIOS() {
  return typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone() {
  return typeof window !== 'undefined' && Boolean(window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);
}

export function AutoCaptureCard() {
  const { familyId, toast } = useApp();
  const queryClient = useQueryClient();

  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTab, setGuideTab] = useState('android'); // 'android' | 'email' | 'ios'
  const [simSource, setSimSource] = useState('GoPay');
  const [simTitle, setSimTitle] = useState('Pembayaran berhasil!');
  const [simText, setSimText] = useState('Mantaap, kamu baru aja bayar Rp25.000 ke Adit Adel Cell pakai GoPay.');
  const [busy, setBusy] = useState(false);

  const { data: capInfo, refetch: refetchToken } = useQuery({
    queryKey: ['captureToken'],
    queryFn: () => api.get('/me/capture-token'),
    enabled: Boolean(guideOpen),
  });

  const handleEnableNotif = async () => {
    const res = await requestPushNotificationPermission();
    toast(res.reason, res.granted ? 'success' : 'info');
  };

  const handleSimulate = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/families/${familyId}/ai/tx-capture/test`, {
        sourceApp: simSource,
        title: simTitle,
        text: simText,
      });
      if (res?.ignored) {
        toast(`Pesan diabaikan (${res.reason}).`, 'info');
      } else {
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        toast('Notifikasi konfirmasi transaksi dibuat! Lihat banner di atas layar.', 'success');
      }
    } catch (err) {
      toast(err.message || 'Gagal membuat notifikasi simulasi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(label, 'success');
    } catch {
      toast('Gagal menyalin otomatis.', 'error');
    }
  };

  const handleRotate = async () => {
    try {
      await api.post('/me/capture-token/rotate', {});
      await refetchToken();
      toast('Token webhook baru berhasil dibuat.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const samplePayload = capInfo
    ? JSON.stringify(
        {
          uid: capInfo.uid,
          familyId: capInfo.familyId,
          sourceApp: '[not_app_name]',
          title: '[not_title]',
          text: '[notification]',
        },
        null,
        2
      )
    : '';

  const appsScriptSnippet = capInfo
    ? `function forwardBankEmails() {
  const url = "${capInfo.webhookUrl}";
  const token = "${capInfo.token}";
  const threads = GmailApp.search('newer_than:1h (subject:transaksi OR subject:pembayaran OR subject:transfer OR BCA OR Mandiri OR GoPay)');
  threads.forEach(t => {
    const m = t.getMessages().pop();
    UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { "X-Ayfa-Capture-Token": token },
      payload: JSON.stringify({
        uid: "${capInfo.uid}",
        familyId: "${capInfo.familyId}",
        sourceApp: "Email Bank",
        title: m.getSubject(),
        text: m.getPlainBody().slice(0, 500)
      }),
      muteHttpExceptions: true
    });
  });
}`
    : '';

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-coral" /> Notifikasi Transaksi Otomatis
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Saat ada transaksi masuk/keluar, AyFa menampilkan notifikasi — ketuk untuk membuka layar konfirmasi (<strong>Ya, Masukkan</strong> / <strong>Tidak</strong>). Berjalan di <strong>Android &amp; iPhone</strong>.
          </p>
        </div>
        <Badge tone="teal">Android &amp; iOS</Badge>
      </div>

      {isIOS() && !isStandalone() && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-2.5 text-[11px] text-amber-900 dark:text-amber-100">
          Di iPhone, pasang AyFa ke <strong>Layar Utama (Add to Home Screen)</strong> lewat Safari terlebih dahulu agar notifikasi aktif.
        </div>
      )}

      <Button variant="soft" onClick={handleEnableNotif} className="w-full text-xs min-h-[38px]">
        <Smartphone className="w-3.5 h-3.5" /> Aktifkan Izin Notifikasi Perangkat
      </Button>

      {/* Live Simulator */}
      <div className="pt-2 border-t border-slate-100 dark:border-dark-border space-y-2">
        <p className="text-xs font-bold">Uji Coba Notifikasi Konfirmasi</p>
        <div className="grid grid-cols-2 gap-2">
          <Input label="Sumber" value={simSource} onChange={(e) => setSimSource(e.target.value)} />
          <Input label="Judul" value={simTitle} onChange={(e) => setSimTitle(e.target.value)} />
        </div>
        <Textarea label="Isi Notifikasi" rows={2} value={simText} onChange={(e) => setSimText(e.target.value)} />
        <Button onClick={handleSimulate} disabled={busy} className="w-full text-xs min-h-[40px]">
          <Bell className="w-3.5 h-3.5" />
          {busy ? 'Mengirim...' : 'Simulasikan Notif Transaksi'}
        </Button>
      </div>

      {/* Setup Guide (Webhook) */}
      <div className="pt-2 border-t border-slate-100 dark:border-dark-border">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-bold text-teal-deep dark:text-teal-300 py-1"
        >
          <span>Hubungkan Otomatis (MacroDroid / Email Bank / iOS Shortcuts)</span>
          {guideOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {guideOpen && capInfo && (
          <div className="space-y-3 pt-2">
            <div className="rounded-xl bg-cream/80 dark:bg-dark-bg p-3 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">Webhook URL</span>
                <button type="button" onClick={() => handleCopy(capInfo.webhookUrl, 'Webhook URL disalin!')} className="text-teal-deep font-bold flex items-center gap-1">
                  <Copy className="w-3 h-3" /> Salin
                </button>
              </div>
              <p className="font-mono text-[10px] break-all text-slate-600 dark:text-slate-300">{capInfo.webhookUrl}</p>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="font-bold">Token Privat (Header: X-Ayfa-Capture-Token)</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => handleCopy(capInfo.token, 'Token disalin!')} className="text-teal-deep font-bold flex items-center gap-1">
                    <Copy className="w-3 h-3" /> Salin
                  </button>
                  <button type="button" onClick={handleRotate} className="text-coral font-bold flex items-center gap-1">
                    <RefreshCw className="w-3 h-3" /> Reset
                  </button>
                </div>
              </div>
              <p className="font-mono text-[10px] break-all text-slate-600 dark:text-slate-300">{capInfo.token}</p>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
              {[
                { id: 'android', label: 'Android' },
                { id: 'email', label: 'Email Bank' },
                { id: 'ios', label: 'iPhone SMS' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setGuideTab(t.id)}
                  className={`min-h-[34px] rounded-lg text-[10px] font-bold ${
                    guideTab === t.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {guideTab === 'android' && (
              <div className="space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                <p>1. Pasang <strong>MacroDroid</strong> di Android.</p>
                <p>2. Trigger: <strong>Notification Received</strong> → pilih hanya aplikasi bank/e-wallet (Gojek, BCA, Mandiri, DANA, dll).</p>
                <p>3. Action: <strong>HTTP Request (POST)</strong> ke Webhook URL di atas dengan header <code>X-Ayfa-Capture-Token</code> dan body JSON:</p>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-2.5 text-[10px] overflow-x-auto">{samplePayload}</pre>
                <p className="text-[10px] text-slate-400">Catatan: Pesan OTP &amp; kode verifikasi otomatis diblokir oleh backend AyFa.</p>
              </div>
            )}

            {guideTab === 'email' && (
              <div className="space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                <p>Jalan di <strong>Android &amp; iPhone</strong>! Buka <code>script.google.com</code> → tempel kode di bawah → pasang Trigger per 10 menit:</p>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-2.5 text-[10px] overflow-x-auto">{appsScriptSnippet}</pre>
                <Button variant="soft" onClick={() => handleCopy(appsScriptSnippet, 'Skrip Google Apps disalin!')} className="w-full text-[11px] min-h-[34px]">
                  <Copy className="w-3 h-3" /> Salin Skrip Apps Script
                </Button>
              </div>
            )}

            {guideTab === 'ios' && (
              <div className="space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                <p>1. Buka aplikasi <strong>Shortcuts (Pintasan)</strong> bawaan iPhone → tab <strong>Automation</strong>.</p>
                <p>2. Pilih <strong>Message</strong> → kata kunci <em>"debit"</em> / <em>"kredit"</em> / <em>"Rp"</em> → jalankan otomatis.</p>
                <p>3. Tambah aksi <strong>Get Contents of URL</strong> (POST JSON) ke Webhook URL dengan header <code>X-Ayfa-Capture-Token</code>.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
