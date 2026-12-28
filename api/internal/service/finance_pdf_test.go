package service

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func seedFinancePDFFixture(t *testing.T, extraCategories int, extraGoals int) (*ToolsService, string) {
	t.Helper()
	ctx := context.Background()
	store := repository.NewMemoryStore("", false)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")

	famID := "fam-pdf-test"
	fam := &domain.Family{
		ID:                   famID,
		Name:                 "Keluarga Fakih & Intan",
		Timezone:             "Asia/Jakarta",
		Currency:             "IDR",
		AllocationNeedsPct:   50,
		AllocationWantsPct:   30,
		AllocationSavingsPct: 20,
		CreatedAt:            time.Now(),
	}
	actor := &domain.Member{UID: "u-fakih", DisplayName: "Fakih", Role: "Suami"}
	if err := store.CreateFamily(ctx, fam, actor); err != nil {
		t.Fatalf("CreateFamily failed: %v", err)
	}

	_ = store.SaveWallet(ctx, famID, &domain.Wallet{
		ID: "w-bca", Name: "BCA Utama", Type: "bank", Currency: "IDR",
		Balance: 12000000, BalanceIDR: 12000000, RateToIDR: 1, IsLiquid: true, Book: "keluarga",
	}, actor, "create")
	_ = store.SaveWallet(ctx, famID, &domain.Wallet{
		ID: "w-usaha", Name: "Kas Usaha", Type: "cash", Currency: "IDR",
		Balance: 3000000, BalanceIDR: 3000000, RateToIDR: 1, IsLiquid: true, Book: "usaha",
	}, actor, "create")

	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "income", Book: "keluarga", WalletID: "w-bca", Amount: 10000000, Currency: "IDR",
		Category: "Gaji", Date: "2026-12-01",
	}, actor)
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "income", Book: "usaha", WalletID: "w-usaha", Amount: 2500000, Currency: "IDR",
		Category: "Penjualan", Date: "2026-12-03",
	}, actor)
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "expense", Book: "keluarga", WalletID: "w-bca", Amount: 1500000, Currency: "IDR",
		Category: "Makan & Minum", Date: "2026-12-05",
	}, actor)
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "expense", Book: "usaha", WalletID: "w-usaha", Amount: 500000, Currency: "IDR",
		Category: "Stok Bahan", Date: "2026-12-06",
	}, actor)
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "transfer", Book: "keluarga", WalletID: "w-bca", ToWalletID: "w-usaha",
		Amount: 1000000, Currency: "IDR", Category: "Transfer", Date: "2026-12-07",
	}, actor)

	_ = store.SaveBudget(ctx, famID, &domain.Budget{
		ID: "b-makan", Month: "2026-12", Category: "Makan & Minum",
		AllocationGroup: "needs", LimitAmount: 1200000,
	}, actor, "create")

	_ = store.SaveGoal(ctx, famID, &domain.Goal{
		ID: "g-rumah", Name: "Beli Rumah 2027", Kind: "tabungan",
		TargetAmount: 50000000, CurrentAmount: 12000000, MonthlyTarget: 2000000, TargetDate: "2027-12-31",
	}, actor, "create")

	for i := 1; i <= extraCategories; i++ {
		_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
			Type: "expense", Book: "keluarga", WalletID: "w-bca", Amount: int64(50000 + i*1000), Currency: "IDR",
			Category: fmt.Sprintf("Kategori Kebutuhan #%02d", i), Date: "2026-12-12",
		}, actor)
	}
	for i := 1; i <= extraGoals; i++ {
		_ = store.SaveGoal(ctx, famID, &domain.Goal{
			ID: fmt.Sprintf("g-extra-%d", i), Name: fmt.Sprintf("Goal Keluarga Tambahan #%d", i), Kind: "tabungan",
			TargetAmount: 10000000, CurrentAmount: 1000000, MonthlyTarget: 500000, TargetDate: "2027-06-30",
		}, actor, "create")
	}

	return tools, famID
}

func TestBuildMonthlyReportPDF_Success(t *testing.T) {
	tools, famID := seedFinancePDFFixture(t, 0, 0)
	data, filename, err := tools.BuildMonthlyReportPDF(context.Background(), famID, "2026-12")
	if err != nil {
		t.Fatalf("BuildMonthlyReportPDF failed: %v", err)
	}
	if filename != "laporan-keuangan-2026-12.pdf" {
		t.Fatalf("unexpected filename: %s", filename)
	}
	if !bytes.HasPrefix(data, []byte("%PDF-1.4")) {
		t.Fatalf("expected PDF header %%PDF-1.4")
	}
	if !bytes.Contains(data, []byte("%%EOF")) {
		t.Fatalf("expected PDF trailer %%%%EOF")
	}

	text := string(data)
	checks := []string{
		"LAPORAN KEUANGAN BULANAN KELUARGA",
		"Keluarga Fakih & Intan",
		"Desember 2026",
		"SKOR KESEHATAN KEUANGAN",
		"Makan & Minum",
		"Beli Rumah 2027",
		"Transfer antar-wallet tidak dihitung",
		"CATATAN EVALUASI BERDUA",
	}
	for _, want := range checks {
		if !strings.Contains(text, want) {
			t.Errorf("expected PDF content to contain %q", want)
		}
	}
}

func TestBuildMonthlyReportPDF_InvalidMonth(t *testing.T) {
	tools, famID := seedFinancePDFFixture(t, 0, 0)
	for _, bad := range []string{"2026-99", "invalid", "12-2026"} {
		_, _, err := tools.BuildMonthlyReportPDF(context.Background(), famID, bad)
		if err == nil || !strings.Contains(err.Error(), "format bulan tidak valid") {
			t.Fatalf("expected format bulan tidak valid error for %q, got %v", bad, err)
		}
	}
}

func TestBuildMonthlyReportPDF_MultiPage(t *testing.T) {
	tools, famID := seedFinancePDFFixture(t, 25, 5)
	data, _, err := tools.BuildMonthlyReportPDF(context.Background(), famID, "2026-12")
	if err != nil {
		t.Fatalf("BuildMonthlyReportPDF multi-page failed: %v", err)
	}
	if !bytes.HasPrefix(data, []byte("%PDF-1.4")) || !bytes.Contains(data, []byte("%%EOF")) {
		t.Fatalf("invalid PDF structure on multi-page report")
	}
	pageObjs := bytes.Count(data, []byte("/Type /Page "))
	if pageObjs < 2 {
		t.Fatalf("expected >= 2 pages for dense report, got %d", pageObjs)
	}
}
