package service

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func seedAdvisorFixture(t *testing.T) (repository.Store, *FinanceService, *ToolsService, string) {
	t.Helper()
	ctx := context.Background()
	store := repository.NewMemoryStore("", false)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")

	famID := "fam-advisor-test"
	fam := &domain.Family{
		ID:                   famID,
		Name:                 "Fakih & Intan",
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
	w := &domain.Wallet{ID: "w-bca", Name: "BCA", Type: "bank", Currency: "IDR", Balance: 10000000, BalanceIDR: 10000000, RateToIDR: 1, IsLiquid: true, Book: "keluarga"}
	w2 := &domain.Wallet{ID: "w-gopay", Name: "GoPay", Type: "ewallet", Currency: "IDR", Balance: 1000000, BalanceIDR: 1000000, RateToIDR: 1, IsLiquid: true, Book: "keluarga"}
	_ = store.SaveWallet(ctx, famID, w, actor, "create")
	_ = store.SaveWallet(ctx, famID, w2, actor, "create")

	// Budget for Makan & Minum: 500k
	_ = store.SaveBudget(ctx, famID, &domain.Budget{
		ID:              "b-makan",
		Month:           "2026-12",
		Category:        "Makan & Minum",
		AllocationGroup: "wants",
		LimitAmount:     500000,
	}, actor, "create")

	// Previous month expense (2026-11): 300k
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "expense", Book: "keluarga", WalletID: "w-bca", Amount: 300000, Currency: "IDR",
		Category: "Makan & Minum", Date: "2026-11-15",
	}, actor)

	// Current month (2026-12): income 5jt, transfer 2jt (must be excluded!), 6 small spends (25k ea) + 600k = 750k Makan & Minum
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "income", Book: "keluarga", WalletID: "w-bca", Amount: 5000000, Currency: "IDR",
		Category: "Gaji", Date: "2026-12-01",
	}, actor)
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "transfer", Book: "keluarga", WalletID: "w-bca", ToWalletID: "w-gopay", Amount: 2000000, Currency: "IDR",
		Category: "Transfer", Date: "2026-12-02",
	}, actor)
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "expense", Book: "keluarga", WalletID: "w-bca", Amount: 600000, Currency: "IDR",
		Category: "Makan & Minum", Date: "2026-12-05",
	}, actor)
	for i := 0; i < 6; i++ {
		_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
			Type: "expense", Book: "keluarga", WalletID: "w-gopay", Amount: 25000, Currency: "IDR",
			Category: "Makan & Minum", Date: "2026-12-10",
		}, actor)
	}
	return store, fin, tools, famID
}

func TestFinancialAdviceMetricsAndScoring(t *testing.T) {
	_, _, tools, famID := seedAdvisorFixture(t)
	resp, err := tools.ComputeFinancialAdvice(context.Background(), famID, "2026-12")
	if err != nil {
		t.Fatalf("ComputeFinancialAdvice failed: %v", err)
	}
	m := resp.Metrics
	if m.Income != 5000000 || m.Expense != 750000 {
		t.Fatalf("transfer must be excluded! got income=%d expense=%d", m.Income, m.Expense)
	}
	if m.HealthScore < 0 || m.HealthScore > 100 || len(m.ScoreBreakdown) != 5 {
		t.Fatalf("invalid health score/breakdown: %+v", m)
	}
	if len(m.OverBudgetCategories) != 1 || m.OverBudgetCategories[0] != "Makan & Minum" {
		t.Fatalf("expected Makan & Minum over budget, got %+v", m.OverBudgetCategories)
	}
	if len(m.TopCategorySpikes) == 0 || m.TopCategorySpikes[0].Category != "Makan & Minum" {
		t.Fatalf("expected MoM spike on Makan & Minum, got %+v", m.TopCategorySpikes)
	}
	if m.SmallFrequentSpend == nil || m.SmallFrequentSpend.Count != 6 || m.SmallFrequentSpend.Total != 150000 {
		t.Fatalf("expected small frequent spend 6x/150k, got %+v", m.SmallFrequentSpend)
	}
}

func TestFinancialAdviceAICacheAndInvalidation(t *testing.T) {
	_, fin, tools, famID := seedAdvisorFixture(t)
	var calls atomic.Int32
	tools.SetAdvisorLLM(func(_ context.Context, m FinancialAdviceMetrics, _ []AdvisorInsightItem) (*AIAdvisorContent, error) {
		calls.Add(1)
		return &AIAdvisorContent{
			Headline:     "Cashflow positif bulan ini",
			Strengths:    []string{"Rasio tabungan bagus"},
			Warnings:     []string{"Makan & Minum melebihi anggaran"},
			ActionPlan:   []string{"Kurangi jajan kecil"},
			CouplePrompt: "Ayo masak lebih sering minggu depan",
			Model:        "mock-gemini",
		}, nil
	})

	ctx := context.Background()
	r1, err := tools.GenerateAIFinancialAdvice(ctx, famID, "2026-12", false)
	if err != nil || r1.AI == nil || r1.AI.Fallback || r1.AI.FromCache {
		t.Fatalf("unexpected first AI advice: %+v err=%v", r1, err)
	}
	// Repeat must hit cache
	r2, err := tools.GenerateAIFinancialAdvice(ctx, famID, "2026-12", false)
	if err != nil || r2.AI == nil || !r2.AI.FromCache {
		t.Fatalf("expected cached AI advice on second call, got %+v err=%v", r2, err)
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("expected 1 LLM call (cached), got %d", got)
	}

	// Add a new transaction -> fingerprint changes -> cache invalidated
	actor := &domain.Member{UID: "u-fakih", DisplayName: "Fakih", Role: "Suami"}
	_, _, _ = fin.CreateTransaction(ctx, famID, &domain.Transaction{
		Type: "expense", Book: "keluarga", WalletID: "w-bca", Amount: 200000, Currency: "IDR",
		Category: "Transport", Date: "2026-12-12",
	}, actor)
	r3, err := tools.GenerateAIFinancialAdvice(ctx, famID, "2026-12", false)
	if err != nil || r3.AI == nil || r3.AI.FromCache {
		t.Fatalf("expected cache invalidation after new tx, got %+v err=%v", r3, err)
	}
	if got := calls.Load(); got != 2 {
		t.Fatalf("expected 2 LLM calls after invalidation, got %d", got)
	}
}

func TestFinancialAdviceFallbackWithoutGeminiKey(t *testing.T) {
	_, _, tools, famID := seedAdvisorFixture(t)
	r, err := tools.GenerateAIFinancialAdvice(context.Background(), famID, "2026-12", false)
	if err != nil {
		t.Fatalf("unexpected error on fallback: %v", err)
	}
	if r.AI == nil || !r.AI.Fallback || r.AI.Model != "rule-engine" {
		t.Fatalf("expected deterministic fallback AI response, got %+v", r.AI)
	}
}
