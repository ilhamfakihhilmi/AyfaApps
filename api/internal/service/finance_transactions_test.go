package service

import (
	"context"
	"fmt"
	"testing"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func TestAutoCategorizeExpenseAndLearnedOverride(t *testing.T) {
	foodCases := []string{"seblak pedas", "kebab turki", "kopi susu gula aren", "beli bakso urat", "gofood ayam geprek"}
	for _, s := range foodCases {
		cat, alloc := AutoCategorizeExpense(s, nil)
		if cat != "Makan & Minum" || alloc != "wants" {
			t.Fatalf("AutoCategorizeExpense(%q) = (%q, %q), want (Makan & Minum, wants)", s, cat, alloc)
		}
	}

	rules := map[string]string{"seblak": "Jajan Berdua"}
	if cat, _ := AutoCategorizeExpense("seblak ceker", rules); cat != "Jajan Berdua" {
		t.Fatalf("expected learned rule override 'Jajan Berdua', got %q", cat)
	}
}

func TestQueryTransactionsPageSummaryAndCursor(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	fam, err := store.GetFamily(ctx, "fam-ayfa-demo")
	if err != nil {
		t.Fatalf("get fam: %v", err)
	}
	famID := "fam-page-test"
	owner := &domain.User{UID: "u-page-1", Email: "p1@ayfa.test", DisplayName: "Fakih", Role: "Suami"}
	actor := &domain.Member{UID: owner.UID, DisplayName: owner.DisplayName, Email: owner.Email, Role: owner.Role}
	_ = store.SaveUser(ctx, owner)
	testFam := *fam
	testFam.ID = famID
	testFam.Name = "Keluarga Page Test"
	_ = store.CreateFamily(ctx, &testFam, actor)
	_ = store.SaveWallet(ctx, famID, &domain.Wallet{ID: "w-bca", Name: "BCA", Type: "bank", Currency: "IDR", Balance: 10000000}, actor, "create")
	_ = store.SaveWallet(ctx, famID, &domain.Wallet{ID: "w-gopay", Name: "GoPay", Type: "ewallet", Currency: "IDR", Balance: 500000}, actor, "create")

	// Seed 5 transactions in 2026-12 across 2 days: 1 income, 3 expenses, 1 transfer
	seeds := []domain.Transaction{
		{Type: "income", Book: "keluarga", WalletID: "w-bca", Category: "Gaji", Amount: 5000000, Date: "2026-12-20", Note: "Gaji Bulanan"},
		{Type: "expense", Book: "keluarga", WalletID: "w-gopay", Category: "Makan & Minum", Amount: 35000, Date: "2026-12-20", Note: "Seblak pedas"},
		{Type: "expense", Book: "usaha", WalletID: "w-bca", Category: "Bahan Baku", Amount: 200000, Date: "2026-12-21", Note: "Tepung kue"},
		{Type: "expense", Book: "keluarga", WalletID: "w-gopay", Category: "Makan & Minum", Amount: 25000, Date: "2026-12-21", Note: "Kebab"},
		{Type: "transfer", Book: "keluarga", WalletID: "w-bca", ToWalletID: "w-gopay", Category: "Transfer", Amount: 300000, Date: "2026-12-21", Note: "Top up GoPay"},
	}
	for i := range seeds {
		tx := seeds[i]
		tx.ClientTxID = fmt.Sprintf("cid-%d", i)
		if _, _, err := fin.CreateTransaction(ctx, famID, &tx, actor); err != nil {
			t.Fatalf("seed tx %d: %v", i, err)
		}
	}

	// Page 1 with limit 2 -> Summary MUST reflect all 5 items (excluding transfer from income/expense/net)
	p1, err := fin.QueryTransactionsPage(ctx, famID, TransactionFilter{Month: "2026-12", Limit: 2})
	if err != nil {
		t.Fatalf("page 1: %v", err)
	}
	if len(p1.Items) != 2 || !p1.HasMore || p1.NextCursor == "" || p1.TotalCount != 5 {
		t.Fatalf("unexpected page 1 meta: len=%d hasMore=%v cursor=%q total=%d", len(p1.Items), p1.HasMore, p1.NextCursor, p1.TotalCount)
	}
	if p1.Summary.TotalIncome != 5000000 || p1.Summary.TotalExpense != 260000 || p1.Summary.NetCashflow != 4740000 {
		t.Fatalf("unexpected full summary on page 1: %+v", p1.Summary)
	}
	if p1.Summary.TransferTotal != 300000 || p1.Summary.TransferCount != 1 {
		t.Fatalf("unexpected transfer summary: %+v", p1.Summary)
	}
	d21 := p1.DailyTotals["2026-12-21"]
	if d21.Expense != 225000 || d21.Income != 0 || d21.Net != -225000 || d21.Count != 3 {
		t.Fatalf("unexpected 2026-12-21 daily total: %+v", d21)
	}

	// Walk remaining pages via cursor -> no duplicates, total 5 items
	seen := map[string]bool{}
	for _, it := range p1.Items {
		seen[it.ID] = true
	}
	cursor := p1.NextCursor
	for cursor != "" {
		pn, err := fin.QueryTransactionsPage(ctx, famID, TransactionFilter{Month: "2026-12", Cursor: cursor, Limit: 2})
		if err != nil {
			t.Fatalf("next page: %v", err)
		}
		for _, it := range pn.Items {
			if seen[it.ID] {
				t.Fatalf("duplicate tx across cursor pages: %s", it.ID)
			}
			seen[it.ID] = true
		}
		if pn.HasMore {
			cursor = pn.NextCursor
		} else {
			cursor = ""
		}
	}
	if len(seen) != 5 {
		t.Fatalf("expected 5 unique txs across pages, got %d", len(seen))
	}

	// Filter by book=usaha
	usaha, err := fin.QueryTransactionsPage(ctx, famID, TransactionFilter{Month: "2026-12", Book: "usaha", Limit: 10})
	if err != nil || usaha.TotalCount != 1 || usaha.Summary.TotalExpense != 200000 {
		t.Fatalf("unexpected usaha filter: %+v err=%v", usaha, err)
	}
}

func TestUpdateTransactionAtomicAndLearnCategory(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	actor := &domain.Member{UID: "uid-fakih", DisplayName: "Fakih", Role: "Suami"}

	bcaBefore, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-bca")
	gpBefore, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-gopay")

	created, _, err := fin.CreateTransaction(ctx, "fam-ayfa-demo", &domain.Transaction{
		Type:     "expense",
		Book:     "keluarga",
		WalletID: "wal-gopay",
		Category: "Belanja Bulanan",
		Amount:   50000,
		Note:     "Seblak depan gang",
		Date:     "2026-12-27",
		RawText:  "beli seblak depan gang 50rb gopay",
	}, actor)
	if err != nil {
		t.Fatalf("create: %v", err)
	}

	// Update: move to BCA, increase amount to 75000, change category to "Makan & Minum" and learn!
	updated, err := fin.UpdateTransaction(ctx, "fam-ayfa-demo", created.ID, &domain.Transaction{
		Type:     "expense",
		Book:     "keluarga",
		WalletID: "wal-bca",
		Category: "Makan & Minum",
		Amount:   75000,
		Note:     "Seblak depan gang",
		Date:     "2026-12-27",
	}, true, "seblak", actor)
	if err != nil {
		t.Fatalf("update: %v", err)
	}
	if updated.RawText != "beli seblak depan gang 50rb gopay" {
		t.Fatalf("expected rawText preserved, got %q", updated.RawText)
	}

	bcaAfter, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-bca")
	gpAfter, _ := store.GetWallet(ctx, "fam-ayfa-demo", "wal-gopay")
	if gpAfter.Balance != gpBefore.Balance {
		t.Fatalf("expected gopay balance restored to %d, got %d", gpBefore.Balance, gpAfter.Balance)
	}
	if bcaAfter.Balance != bcaBefore.Balance-75000 {
		t.Fatalf("expected bca balance %d, got %d", bcaBefore.Balance-75000, bcaAfter.Balance)
	}

	fam, _ := store.GetFamily(ctx, "fam-ayfa-demo")
	if fam.CategoryRules["seblak"] != "Makan & Minum" {
		t.Fatalf("expected learned rule seblak=>Makan & Minum, got %+v", fam.CategoryRules)
	}
}
