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

func TestBulkDeleteTransactionsByScopeAndRollback(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	fam, err := store.GetFamily(ctx, "fam-ayfa-demo")
	if err != nil {
		t.Fatalf("get fam: %v", err)
	}
	famID := "fam-bulk-del"
	owner := &domain.User{UID: "u-bulk-1", Email: "b1@ayfa.test", DisplayName: "Fakih", Role: "Suami"}
	actor := &domain.Member{UID: owner.UID, DisplayName: owner.DisplayName, Email: owner.Email, Role: owner.Role}
	_ = store.SaveUser(ctx, owner)
	testFam := *fam
	testFam.ID = famID
	testFam.Name = "Keluarga Bulk Delete"
	_ = store.CreateFamily(ctx, &testFam, actor)
	_ = store.SaveWallet(ctx, famID, &domain.Wallet{ID: "w-bca", Name: "BCA", Type: "bank", Currency: "IDR", Balance: 10000000}, actor, "create")
	_ = store.SaveWallet(ctx, famID, &domain.Wallet{ID: "w-gopay", Name: "GoPay", Type: "ewallet", Currency: "IDR", Balance: 500000}, actor, "create")

	seeds := []domain.Transaction{
		{Type: "expense", Book: "keluarga", WalletID: "w-gopay", Category: "Makan & Minum", Amount: 50000, Date: "2025-11-10", Note: "Kopi 2025"},
		{Type: "income", Book: "keluarga", WalletID: "w-bca", Category: "Gaji", Amount: 2000000, Date: "2026-11-05", Note: "Bonus Nov"},
		{Type: "expense", Book: "keluarga", WalletID: "w-gopay", Category: "Makan & Minum", Amount: 30000, Date: "2026-12-20", Note: "Bakso"},
		{Type: "expense", Book: "usaha", WalletID: "w-bca", Category: "Bahan Baku", Amount: 100000, Date: "2026-12-20", Note: "Tepung"},
		{Type: "transfer", Book: "keluarga", WalletID: "w-bca", ToWalletID: "w-gopay", Category: "Transfer", Amount: 200000, Date: "2026-12-21", Note: "Top up"},
	}
	for i := range seeds {
		tx := seeds[i]
		tx.ClientTxID = fmt.Sprintf("bulk-%d", i)
		if _, _, err := fin.CreateTransaction(ctx, famID, &tx, actor); err != nil {
			t.Fatalf("seed %d: %v", i, err)
		}
	}

	// 1. Validation errors
	for _, bad := range []BulkDeleteTransactionsInput{
		{Scope: "invalid"},
		{Scope: "year", Value: "26"},
		{Scope: "month", Value: "2026-13"},
		{Scope: "date", Value: "2026/12/20"},
	} {
		if _, err := fin.BulkDeleteTransactions(ctx, famID, bad, actor); err == nil {
			t.Fatalf("expected validation error for %+v", bad)
		}
	}

	// 2. Dry run on all records must NOT delete or mutate balances
	dry, err := fin.BulkDeleteTransactions(ctx, famID, BulkDeleteTransactionsInput{Scope: "all", DryRun: true}, actor)
	if err != nil {
		t.Fatalf("dry run: %v", err)
	}
	if dry.MatchedCount != 5 || dry.DeletedCount != 0 || dry.TotalIncome != 2000000 || dry.TotalExpense != 180000 || dry.TransferCount != 1 {
		t.Fatalf("unexpected dry run result: %+v", dry)
	}

	// 3. Delete by date (2026-12-20, book=keluarga only)
	delDateBook, err := fin.BulkDeleteTransactions(ctx, famID, BulkDeleteTransactionsInput{Scope: "date", Value: "2026-12-20", Book: "keluarga"}, actor)
	if err != nil || delDateBook.DeletedCount != 1 || delDateBook.FailedCount != 0 {
		t.Fatalf("delete date+book: %+v err=%v", delDateBook, err)
	}
	remaining, _ := store.ListTransactions(ctx, famID, false)
	if len(remaining) != 4 {
		t.Fatalf("expected 4 remaining after date+book delete, got %d", len(remaining))
	}

	// 4. Delete by month (2026-12 -> removes remaining 2026-12-20 usaha & 2026-12-21 transfer)
	delMonth, err := fin.BulkDeleteTransactions(ctx, famID, BulkDeleteTransactionsInput{Scope: "month", Value: "2026-12"}, actor)
	if err != nil || delMonth.DeletedCount != 2 {
		t.Fatalf("delete month: %+v err=%v", delMonth, err)
	}

	// 5. Delete by year (2026 -> removes 2026-11-05 income, keeps 2025-11-10)
	delYear, err := fin.BulkDeleteTransactions(ctx, famID, BulkDeleteTransactionsInput{Scope: "year", Value: "2026"}, actor)
	if err != nil || delYear.DeletedCount != 1 {
		t.Fatalf("delete year: %+v err=%v", delYear, err)
	}
	remaining, _ = store.ListTransactions(ctx, famID, false)
	if len(remaining) != 1 || remaining[0].Date != "2025-11-10" {
		t.Fatalf("expected only 2025-11-10 left, got %+v", remaining)
	}

	// 6. Delete all remaining -> wallets must be restored exactly to initial balances & items in trash
	delAll, err := fin.BulkDeleteTransactions(ctx, famID, BulkDeleteTransactionsInput{Scope: "all"}, actor)
	if err != nil || delAll.DeletedCount != 1 {
		t.Fatalf("delete all: %+v err=%v", delAll, err)
	}
	bcaAfter, _ := store.GetWallet(ctx, famID, "w-bca")
	gpAfter, _ := store.GetWallet(ctx, famID, "w-gopay")
	if bcaAfter.Balance != 10000000 || gpAfter.Balance != 500000 {
		t.Fatalf("expected wallets restored (10000000, 500000), got (%d, %d)", bcaAfter.Balance, gpAfter.Balance)
	}
	trash, _ := store.ListTrash(ctx, famID)
	if len(trash) != 5 {
		t.Fatalf("expected 5 soft-deleted txs in trash, got %d", len(trash))
	}
}
