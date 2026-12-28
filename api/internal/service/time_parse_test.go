package service

import (
	"context"
	"testing"

	"ayfa-api/internal/repository"
)

func TestExtractSpokenOrReceiptTime(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{"malam dot format", "makan malam Rp20.000 jam 08.30 malam", "20:30"},
		{"pagi hour only", "sarapan 15rb jam 7 pagi", "07:00"},
		{"siang afternoon", "kopi 25rb jam 2 siang", "14:00"},
		{"sore evening", "jajan 10rb jam 5 sore", "17:00"},
		{"setengah malam", "beli mie jam setengah 9 malam", "20:30"},
		{"setengah pagi", "sarapan jam setengah 7 pagi", "06:30"},
		{"setengah 1 siang", "makan siang jam setengah 1 siang", "12:30"},
		{"setengah 1 malam", "lembur jam setengah 1 malam", "00:30"},
		{"midnight", "begadang beli kopi jam 12 malam", "00:00"},
		{"noon", "makan siang jam 12 siang", "12:00"},
		{"dana qris bullet", "27 Des 2026 • 20:34\nTotal Bayar Rp102.700", "20:34"},
		{"bca with seconds and wib", "28/12/2026 14:05:33 WIB\nTransfer Berhasil", "14:05"},
		{"no time present", "beli sayur 35rb tunai", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := extractSpokenOrReceiptTime(tc.in)
			if got != tc.want {
				t.Fatalf("extractSpokenOrReceiptTime(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestParseVoiceLocalFallbackKeepsTransactionWithTime(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	tools := NewToolsService(store, NewFinanceService(store), "")

	res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
		Transcript: "makan malam Rp20.000 jam 08.30 malam",
		Context:    "auto",
		ClientDate: "2026-12-28",
	})
	if err != nil {
		t.Fatalf("ParseVoice failed: %v", err)
	}
	if res.Intent != "transaction" {
		t.Fatalf("got intent=%q, want transaction", res.Intent)
	}
	if res.Transaction == nil {
		t.Fatal("expected Transaction draft")
	}
	if res.Transaction.Amount != 20000 {
		t.Fatalf("got amount=%d, want 20000", res.Transaction.Amount)
	}
	if res.Transaction.Time != "20:30" {
		t.Fatalf("got time=%q, want 20:30", res.Transaction.Time)
	}
}

func TestParseReceiptLocalFallbackExtractsTime(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	tools := NewToolsService(store, NewFinanceService(store), "")

	draft, err := tools.ParseReceipt(ctx, "fam-ayfa-demo", ReceiptInput{
		Filename: "dana-qris.jpg",
		OCRText:  "27 Des 2026 • 20:34\nPembayaran ke O SAVE UJUNG HARAPAN\nTotal Bayar Rp102.700\nSaldo DANA",
	})
	if err != nil {
		t.Fatalf("ParseReceipt failed: %v", err)
	}
	if draft.Amount != 102700 {
		t.Fatalf("got amount=%d, want 102700", draft.Amount)
	}
	if draft.Time != "20:34" {
		t.Fatalf("got time=%q, want 20:34", draft.Time)
	}
}

func TestAIChatLocalDraftExtractsTime(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	tools := NewToolsService(store, NewFinanceService(store), "")

	res, err := tools.AIChat(ctx, "fam-ayfa-demo", "makan malam 20rb jam 8.30 malam")
	if err != nil {
		t.Fatalf("AIChat failed: %v", err)
	}
	if res.DraftTransaction == nil {
		t.Fatal("expected DraftTransaction")
	}
	if res.DraftTransaction.Amount != 20000 {
		t.Fatalf("got amount=%d, want 20000", res.DraftTransaction.Amount)
	}
	if res.DraftTransaction.Time != "20:30" {
		t.Fatalf("got time=%q, want 20:30", res.DraftTransaction.Time)
	}
}
