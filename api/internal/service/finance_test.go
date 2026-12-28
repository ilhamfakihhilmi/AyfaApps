package service

import (
	"context"
	"crypto/sha256"
	"testing"
	"time"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func TestComputeFreeCashAndAllocation(t *testing.T) {
	// Odd income: 1,000,003 must have ZERO rounding loss.
	needs, wants, savings := ComputeAllocationTargets(1000003, 50, 30, 20)
	if needs+wants+savings != 1000003 {
		t.Fatalf("allocation sum mismatch: %d + %d + %d != 1000003", needs, wants, savings)
	}

	// Free cash formula: liquid - unpaidBills - unpaidInstallments - remainingSavings
	free := ComputeFreeCash(20000000, 1500000, 4800000, 1200000)
	if free != 12500000 {
		t.Fatalf("expected 12500000, got %d", free)
	}

	// Negative free cash edge case
	neg := ComputeFreeCash(1000000, 1500000, 500000, 0)
	if neg != -1000000 {
		t.Fatalf("expected -1000000, got %d", neg)
	}
}

func TestSplitAndGoalEstimation(t *testing.T) {
	a, b := CalculateSplit(100001, 50)
	if a+b != 100001 {
		t.Fatalf("split sum mismatch: %d + %d != 100001", a, b)
	}

	// Exact ceiling division
	if m := EstimateGoalMonths(10000000, 2500000, 2000000); m != 4 {
		t.Fatalf("expected 4 months, got %d", m)
	}
	if m := EstimateGoalMonths(10000000, 10000000, 1000000); m != 0 {
		t.Fatalf("expected 0 months when reached, got %d", m)
	}
	if m := EstimateGoalMonths(10000000, 1000000, 0); m != -1 {
		t.Fatalf("expected -1 months when monthly target 0, got %d", m)
	}
}

func TestTransferNeutralityAndAtomicSoftDeleteRestore(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	actor := &domain.Member{UID: "uid-fakih", DisplayName: "Fakih"}
	month := time.Now().Format("2006-01")

	beforeDash, err := fin.ComputeDashboard(ctx, "fam-ayfa-demo", month)
	if err != nil {
		t.Fatalf("dashboard failed: %v", err)
	}
	beforeBCA, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-bca")
	beforeTab, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-tabungan")

	tx, dup, err := fin.CreateTransaction(ctx, "fam-ayfa-demo", &domain.Transaction{
		ClientTxID:      "offline-tx-uuid-1",
		Type:            "transfer",
		Book:            "keluarga",
		WalletID:        "wal-bca",
		ToWalletID:      "wal-tabungan",
		AllocationGroup: "savings",
		Amount:          1000000,
		Note:            "Uji transfer",
		Date:            time.Now().Format("2006-01-02"),
	}, actor)
	if err != nil || dup {
		t.Fatalf("create transfer failed: err=%v dup=%v", err, dup)
	}

	// Idempotent duplicate check
	_, dup2, err := fin.CreateTransaction(ctx, "fam-ayfa-demo", &domain.Transaction{
		ClientTxID: "offline-tx-uuid-1",
		Type:       "transfer",
		WalletID:   "wal-bca",
		ToWalletID: "wal-tabungan",
		Amount:     1000000,
	}, actor)
	if err != nil || !dup2 {
		t.Fatalf("expected duplicate to be skipped: err=%v dup=%v", err, dup2)
	}

	afterBCA, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-bca")
	afterTab, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-tabungan")
	if afterBCA.Balance != beforeBCA.Balance-1000000 || afterTab.Balance != beforeTab.Balance+1000000 {
		t.Fatalf("transfer wallet balances incorrect: BCA=%d Tab=%d", afterBCA.Balance, afterTab.Balance)
	}

	afterDash, _ := fin.ComputeDashboard(ctx, "fam-ayfa-demo", month)
	if afterDash.MonthlySummary.TotalIncome != beforeDash.MonthlySummary.TotalIncome ||
		afterDash.MonthlySummary.TotalExpense != beforeDash.MonthlySummary.TotalExpense {
		t.Fatalf("transfer must NOT affect income or expense totals")
	}

	// Soft delete must reverse balances
	if err := store.SoftDeleteTransactionAtomic(ctx, "fam-ayfa-demo", tx.ID, actor); err != nil {
		t.Fatalf("soft delete failed: %v", err)
	}
	revBCA, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-bca")
	revTab, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-tabungan")
	if revBCA.Balance != beforeBCA.Balance || revTab.Balance != beforeTab.Balance {
		t.Fatalf("soft delete did not reverse balances: BCA=%d Tab=%d", revBCA.Balance, revTab.Balance)
	}

	// Restore must reapply balances
	if err := store.RestoreTransactionAtomic(ctx, "fam-ayfa-demo", tx.ID, actor); err != nil {
		t.Fatalf("restore failed: %v", err)
	}
	resBCA, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-bca")
	if resBCA.Balance != beforeBCA.Balance-1000000 {
		t.Fatalf("restore did not reapply balance: BCA=%d", resBCA.Balance)
	}
}

func TestPINLockoutAndPrivateIsolation(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	key := sha256.Sum256([]byte("test-encryption-key"))
	prv := NewPrivateService(store, key[:], "test-secret")

	if _, err := prv.SetupPIN(ctx, "uid-fakih", "654321"); err != nil {
		t.Fatalf("SetupPIN failed: %v", err)
	}
	if _, err := prv.CreateItem(ctx, "uid-fakih", "note", "Kado", "Beli jam tangan", 1500000); err != nil {
		t.Fatalf("CreateItem failed: %v", err)
	}

	// Partner Intan must NEVER see Fakih's private items.
	intanItems, err := prv.ListItems(ctx, "uid-intan")
	if err != nil {
		t.Fatalf("ListItems for Intan failed: %v", err)
	}
	if len(intanItems) != 0 {
		t.Fatalf("partner must see 0 of Fakih's private items, got %d", len(intanItems))
	}

	// 5 failed attempts must lock out PIN verification.
	for i := 0; i < MaxPINAttempts; i++ {
		if _, err := prv.VerifyPIN(ctx, "uid-fakih", "000000"); err == nil {
			t.Fatalf("wrong PIN should fail on attempt %d", i+1)
		}
	}
	st, _ := prv.Status(ctx, "uid-fakih")
	if !st.IsLocked {
		t.Fatalf("expected private space to be locked after %d failed attempts", MaxPINAttempts)
	}
	// Even correct PIN must be rejected while locked.
	if _, err := prv.VerifyPIN(ctx, "uid-fakih", "654321"); err == nil {
		t.Fatalf("locked private space must reject even the correct PIN")
	}
}

func TestTransactionTimeCreateDefaultAndUpdate(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	actor := &domain.Member{UID: "uid-fakih", DisplayName: "Fakih", Role: "Suami"}

	wallets, err := store.ListWallets(ctx, "fam-ayfa-demo", false)
	if err != nil || len(wallets) == 0 {
		t.Fatalf("expected seeded wallets: %v", err)
	}
	wID := wallets[0].ID

	// 1. Explicit time
	tx1, _, err := fin.CreateTransaction(ctx, "fam-ayfa-demo", &domain.Transaction{
		Type:     "expense",
		WalletID: wID,
		Category: "Makan & Minum",
		Amount:   25000,
		Date:     "2026-12-28",
		Time:     "19:45",
	}, actor)
	if err != nil || tx1.Time != "19:45" {
		t.Fatalf("expected time 19:45, got %+v err=%v", tx1, err)
	}

	// 2. Empty time defaults to HH:MM
	tx2, _, err := fin.CreateTransaction(ctx, "fam-ayfa-demo", &domain.Transaction{
		Type:     "expense",
		WalletID: wID,
		Category: "Makan & Minum",
		Amount:   15000,
		Date:     "2026-12-28",
	}, actor)
	if err != nil || len(tx2.Time) != 5 || tx2.Time[2] != ':' {
		t.Fatalf("expected default HH:MM time, got %+v err=%v", tx2, err)
	}

	// 3. Updating without time preserves existing time
	kept, err := fin.UpdateTransaction(ctx, "fam-ayfa-demo", tx1.ID, &domain.Transaction{
		Type:     "expense",
		WalletID: wID,
		Category: "Makan & Minum",
		Amount:   30000,
		Date:     "2026-12-28",
	}, false, "", actor)
	if err != nil || kept.Time != "19:45" {
		t.Fatalf("expected preserved time 19:45, got %+v err=%v", kept, err)
	}

	// 4. Updating with explicit time changes it
	updated, err := fin.UpdateTransaction(ctx, "fam-ayfa-demo", tx1.ID, &domain.Transaction{
		Type:     "expense",
		WalletID: wID,
		Category: "Makan & Minum",
		Amount:   30000,
		Date:     "2026-12-28",
		Time:     "21:15",
	}, false, "", actor)
	if err != nil || updated.Time != "21:15" {
		t.Fatalf("expected updated time 21:15, got %+v err=%v", updated, err)
	}
}
