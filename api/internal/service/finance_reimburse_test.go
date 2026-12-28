package service

import (
	"context"
	"testing"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func TestReimburseLifecycleAndSummary(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)

	famID := "fam-ayfa-demo"
	wallets, err := store.ListWallets(ctx, famID, false)
	if err != nil || len(wallets) == 0 {
		t.Fatalf("ListWallets failed: %v", err)
	}
	wID := wallets[0].ID
	initialBal := wallets[0].Balance
	actor := &domain.Member{UID: "uid-fakih", DisplayName: "Fakih"}

	// Create normal expense and talangan expense
	tx1, _, err := fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type:     "expense",
		Book:     "keluarga",
		WalletID: wID,
		Category: "Transportasi",
		Amount:   100000,
		Note:     "Bensin dinas kantor",
		Date:     "2026-12-28",
	}, actor)
	if err != nil {
		t.Fatalf("CreateTransaction tx1: %v", err)
	}
	tx2, _, err := fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type:            "expense",
		Book:            "keluarga",
		WalletID:        wID,
		Category:        "Makan & Minum",
		Amount:          50000,
		Note:            "Makan siang tim",
		Date:            "2026-12-28",
		ReimburseStatus: "pending",
	}, actor)
	if err != nil {
		t.Fatalf("CreateTransaction tx2: %v", err)
	}

	balAfterCreate, _ := store.GetWallet(ctx, famID, wID)
	wantBal := initialBal - 150000
	if balAfterCreate.Balance != wantBal {
		t.Fatalf("balance after create = %d, want %d", balAfterCreate.Balance, wantBal)
	}

	// Cycle tx1: "" -> "pending"
	updated, err := fin.UpdateTransactionReimburseStatus(ctx, famID, tx1.ID, "pending", actor)
	if err != nil || updated.ReimburseStatus != "pending" || updated.ReimbursedAt != nil {
		t.Fatalf("expected tx1 pending with nil ReimbursedAt, got %+v err=%v", updated, err)
	}

	// Cycle tx2: "pending" -> "reimbursed"
	updated2, err := fin.UpdateTransactionReimburseStatus(ctx, famID, tx2.ID, "reimbursed", actor)
	if err != nil || updated2.ReimburseStatus != "reimbursed" || updated2.ReimbursedAt == nil {
		t.Fatalf("expected tx2 reimbursed with timestamp, got %+v err=%v", updated2, err)
	}

	// Wallet balance must remain untouched when changing reimburse status
	balAfterReimburse, _ := store.GetWallet(ctx, famID, wID)
	if balAfterReimburse.Balance != wantBal {
		t.Fatalf("reimburse toggle must not alter wallet balance: got %d want %d", balAfterReimburse.Balance, wantBal)
	}

	// Query filtered by pending: summary still reports BOTH pending & reimbursed totals!
	page, err := fin.QueryTransactionsPage(ctx, famID, TransactionFilter{
		Month:           "2026-12",
		ReimburseStatus: "pending",
	})
	if err != nil {
		t.Fatalf("QueryTransactionsPage: %v", err)
	}
	if page.Summary.ReimbursePendingCount != 1 || page.Summary.ReimbursePendingTotal != 100000 {
		t.Fatalf("unexpected pending summary: %+v", page.Summary)
	}
	if page.Summary.ReimburseDoneCount != 1 || page.Summary.ReimburseDoneTotal != 50000 {
		t.Fatalf("unexpected reimbursed summary: %+v", page.Summary)
	}
	if len(page.Items) != 1 || page.Items[0].ID != tx1.ID {
		t.Fatalf("expected only tx1 in pending filter, got %d items", len(page.Items))
	}

	// Filter by reimbursed
	pageDone, err := fin.QueryTransactionsPage(ctx, famID, TransactionFilter{
		Month:           "2026-12",
		ReimburseStatus: "reimbursed",
	})
	if err != nil || len(pageDone.Items) != 1 || pageDone.Items[0].ID != tx2.ID {
		t.Fatalf("expected only tx2 in reimbursed filter, got %+v err=%v", pageDone, err)
	}

	// Filter by any
	pageAny, err := fin.QueryTransactionsPage(ctx, famID, TransactionFilter{
		Month:           "2026-12",
		ReimburseStatus: "any",
	})
	if err != nil || len(pageAny.Items) != 2 {
		t.Fatalf("expected 2 items in any filter, got %d err=%v", len(pageAny.Items), err)
	}

	// Revert tx2 -> ""
	cleared, err := fin.UpdateTransactionReimburseStatus(ctx, famID, tx2.ID, "", actor)
	if err != nil || cleared.ReimburseStatus != "" || cleared.ReimbursedAt != nil {
		t.Fatalf("expected tx2 cleared, got %+v err=%v", cleared, err)
	}
}
