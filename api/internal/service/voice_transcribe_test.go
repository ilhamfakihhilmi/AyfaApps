package service

import (
	"context"
	"strings"
	"testing"

	"ayfa-api/internal/repository"
)

func TestNormalizeAudioMimeType(t *testing.T) {
	cases := []struct {
		in      string
		want    string
		wantErr bool
	}{
		{"", "audio/webm", false},
		{"application/octet-stream", "audio/webm", false},
		{"audio/webm;codecs=opus", "audio/webm", false},
		{"audio/mp4;codecs=mp4a.40.2", "audio/mp4", false},
		{"audio/x-m4a", "audio/mp4", false},
		{"audio/m4a", "audio/mp4", false},
		{"video/mp4", "audio/mp4", false},
		{"video/webm;codecs=opus", "audio/webm", false},
		{"audio/x-wav", "audio/wav", false},
		{"audio/ogg;codecs=opus", "audio/ogg", false},
		{"image/png", "", true},
		{"text/plain", "", true},
	}
	for _, tc := range cases {
		got, err := normalizeAudioMimeType(tc.in)
		if tc.wantErr {
			if err == nil {
				t.Fatalf("expected error for %q, got %q", tc.in, got)
			}
			continue
		}
		if err != nil {
			t.Fatalf("unexpected error for %q: %v", tc.in, err)
		}
		if got != tc.want {
			t.Fatalf("normalizeAudioMimeType(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestTranscribeVoiceAudioValidationAndMock(t *testing.T) {
	store := repository.NewMemoryStore("", false)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")
	ctx := context.Background()

	if _, err := tools.TranscribeVoiceAudio(ctx, VoiceTranscribeInput{}); err == nil || !strings.Contains(err.Error(), "kosong") {
		t.Fatalf("expected empty audio error, got %v", err)
	}

	oversized := make([]byte, MaxVoiceAudioBytes+1)
	if _, err := tools.TranscribeVoiceAudio(ctx, VoiceTranscribeInput{AudioBytes: oversized, MimeType: "audio/mp4"}); err == nil || !strings.Contains(err.Error(), "maksimal 8 MB") {
		t.Fatalf("expected oversized error, got %v", err)
	}

	if _, err := tools.TranscribeVoiceAudio(ctx, VoiceTranscribeInput{AudioBytes: []byte("abc"), MimeType: "audio/mp4"}); err == nil || !strings.Contains(err.Error(), "belum aktif") {
		t.Fatalf("expected missing key error, got %v", err)
	}

	tools.SetAudioTranscribeLLM(func(_ context.Context, in VoiceTranscribeInput) (*VoiceTranscribeResult, error) {
		if in.MimeType != "audio/mp4" {
			t.Fatalf("expected normalized audio/mp4, got %s", in.MimeType)
		}
		return &VoiceTranscribeResult{Transcript: "  beli kopi 35rb gopay  ", Model: "mock-gemini"}, nil
	})
	res, err := tools.TranscribeVoiceAudio(ctx, VoiceTranscribeInput{AudioBytes: []byte("fake-audio"), MimeType: "audio/x-m4a"})
	if err != nil {
		t.Fatalf("expected mock success, got %v", err)
	}
	if res.Transcript != "beli kopi 35rb gopay" || res.Model != "mock-gemini" {
		t.Fatalf("unexpected result: %+v", res)
	}

	tools.SetAudioTranscribeLLM(func(_ context.Context, _ VoiceTranscribeInput) (*VoiceTranscribeResult, error) {
		return &VoiceTranscribeResult{Transcript: "   "}, nil
	})
	if _, err := tools.TranscribeVoiceAudio(ctx, VoiceTranscribeInput{AudioBytes: []byte("silence"), MimeType: "audio/webm"}); err == nil || !strings.Contains(err.Error(), "tidak terdengar") {
		t.Fatalf("expected empty transcript error, got %v", err)
	}
}
