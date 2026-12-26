package service

import (
	"context"
	"testing"
	"time"

	"ayfa-api/internal/repository"
)

func TestParseReceiptIndonesianMBanking(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")

	t.Run("m-BCA transfer to external recipient", func(t *testing.T) {
		draft, err := tools.ParseReceipt(ctx, "fam-ayfa-demo", ReceiptInput{
			Filename: "bukti-bca.jpg",
			OCRText:  "m-Transfer BERHASIL\n26/12/2026 11:30:00\nKe: WARUNG BU SITI\nNo Rek 1234567890\nNominal Rp 175.000,00\nBCA",
		})
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if draft.Amount != 175000 {
			t.Fatalf("expected amount 175000, got %d", draft.Amount)
		}
		if draft.Date != "2026-12-26" {
			t.Fatalf("expected date 2026-12-26, got %s", draft.Date)
		}
		if draft.WalletID != "wal-bca" {
			t.Fatalf("expected walletId wal-bca, got %s", draft.WalletID)
		}
		if draft.Type != "expense" {
			t.Fatalf("expected expense, got %s", draft.Type)
		}
		if !draft.RequiresConfirmation {
			t.Fatalf("expected requiresConfirmation=true")
		}
		if draft.ExtractionSource != "ocr" {
			t.Fatalf("expected extractionSource=ocr, got %s", draft.ExtractionSource)
		}
	})

	t.Run("internal transfer BCA to GoPay", func(t *testing.T) {
		draft, err := tools.ParseReceipt(ctx, "fam-ayfa-demo", ReceiptInput{
			OCRText: "Top Up GoPay Berhasil\nDari: BCA\nKe: GoPay\nNominal Rp 500.000,00\n26/12/2026",
		})
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if draft.Type != "transfer" {
			t.Fatalf("expected transfer, got %s", draft.Type)
		}
		if draft.WalletID != "wal-bca" || draft.ToWalletID != "wal-gopay" {
			t.Fatalf("expected wal-bca -> wal-gopay, got %s -> %s", draft.WalletID, draft.ToWalletID)
		}
		if draft.Amount != 500000 {
			t.Fatalf("expected amount 500000, got %d", draft.Amount)
		}
	})

	t.Run("incoming transfer", func(t *testing.T) {
		draft, err := tools.ParseReceipt(ctx, "fam-ayfa-demo", ReceiptInput{
			OCRText: "Dana Masuk\nIDR 2,500,000.00\nRekening Tujuan BCA",
		})
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if draft.Type != "income" {
			t.Fatalf("expected income, got %s", draft.Type)
		}
		if draft.Amount != 2500000 {
			t.Fatalf("expected amount 2500000, got %d", draft.Amount)
		}
	})

	t.Run("receipt Indomaret", func(t *testing.T) {
		draft, err := tools.ParseReceipt(ctx, "fam-ayfa-demo", ReceiptInput{
			OCRText: "INDOMARET\n26 Des 2026\nSUSU UHT 18.000\nROTI 12.500\nTOTAL Rp 64.500",
		})
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if draft.Amount != 64500 {
			t.Fatalf("expected amount 64500, got %d", draft.Amount)
		}
		if draft.Category != "Belanja Bulanan" {
			t.Fatalf("expected category Belanja Bulanan, got %s", draft.Category)
		}
		if draft.Date != "2026-12-26" {
			t.Fatalf("expected date 2026-12-26, got %s", draft.Date)
		}
	})

	t.Run("empty unreadable fallback", func(t *testing.T) {
		draft, err := tools.ParseReceipt(ctx, "fam-ayfa-demo", ReceiptInput{
			Filename: "IMG_9999.jpg",
		})
		if err != nil {
			t.Fatalf("ParseReceipt failed: %v", err)
		}
		if draft.Amount != 0 {
			t.Fatalf("expected amount 0, got %d", draft.Amount)
		}
		if draft.ExtractionSource != "fallback" {
			t.Fatalf("expected fallback, got %s", draft.ExtractionSource)
		}
		if !draft.RequiresConfirmation {
			t.Fatalf("expected requiresConfirmation=true")
		}
	})
}

func TestAIChatVoiceIndonesian(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")
	yesterday := time.Now().AddDate(0, 0, -1).Format("2006-01-02")

	t.Run("spoken expense with gopay", func(t *testing.T) {
		res, err := tools.AIChat(ctx, "fam-ayfa-demo", "beli kopi lima puluh ribu pakai gopay")
		if err != nil {
			t.Fatalf("AIChat failed: %v", err)
		}
		d := res.DraftTransaction
		if d == nil || d.Type != "expense" || d.Amount != 50000 || d.WalletID != "wal-gopay" || d.Category != "Makan & Kopi" || d.AllocationGroup != "wants" {
			t.Fatalf("unexpected draft: %+v", d)
		}
	})

	t.Run("spoken income with half million and yesterday", func(t *testing.T) {
		res, err := tools.AIChat(ctx, "fam-ayfa-demo", "gaji masuk dua setengah juta bca kemarin")
		if err != nil {
			t.Fatalf("AIChat failed: %v", err)
		}
		d := res.DraftTransaction
		if d == nil || d.Type != "income" || d.Amount != 2500000 || d.WalletID != "wal-bca" || d.Category != "Gaji" || d.Date != yesterday {
			t.Fatalf("unexpected draft (want date %s): %+v", yesterday, d)
		}
	})

	t.Run("spoken transfer between wallets", func(t *testing.T) {
		res, err := tools.AIChat(ctx, "fam-ayfa-demo", "transfer seratus lima puluh ribu dari bca ke tabungan")
		if err != nil {
			t.Fatalf("AIChat failed: %v", err)
		}
		d := res.DraftTransaction
		if d == nil || d.Type != "transfer" || d.Amount != 150000 || d.WalletID != "wal-bca" || d.ToWalletID != "wal-tabungan" {
			t.Fatalf("unexpected draft: %+v", d)
		}
	})

	t.Run("business book sale", func(t *testing.T) {
		res, err := tools.AIChat(ctx, "fam-ayfa-demo", "jual kue 350rb kas usaha")
		if err != nil {
			t.Fatalf("AIChat failed: %v", err)
		}
		d := res.DraftTransaction
		if d == nil || d.Type != "income" || d.Book != "usaha" || d.Amount != 350000 || d.WalletID != "wal-usaha" || d.Category != "Penjualan" {
			t.Fatalf("unexpected draft: %+v", d)
		}
	})
}
