package service

import (
	"context"
	"strings"
	"testing"
)

func TestGeminiProModelsPriority(t *testing.T) {
	store, fin, tools, _ := seedAdvisorFixture(t)
	_ = store
	_ = fin
	tools.SetGeminiModel("gemini-2.5-flash")
	models := tools.geminiProModelsToTry()
	if len(models) == 0 || models[0] != "gemini-2.5-pro" {
		t.Fatalf("expected gemini-2.5-pro as highest priority, got %+v", models)
	}
}

func TestAIChatConsultationDoesNotDraftFakeYearTransaction(t *testing.T) {
	_, _, tools, famID := seedAdvisorFixture(t)
	prompt := "Berdasarkan laporan Desember 2026 (Kondisi Keuangan Perlu Perhatian: pemasukan Rp 11.757.670, pengeluaran Rp 11.311.538, uang bebas -Rp 1.905.402), pos mana yang paling realistis kami kurangi bulan depan?"

	// 1. Smart rule-based fallback mode (no Gemini key)
	resFallback, err := tools.AIChatWithHistory(context.Background(), famID, prompt, nil)
	if err != nil {
		t.Fatalf("AIChat fallback failed: %v", err)
	}
	if resFallback.DraftTransaction != nil || resFallback.RequiresConfirmation {
		t.Fatalf("consultation prompt MUST NOT draft a transaction! got %+v", resFallback)
	}
	if !strings.Contains(resFallback.Reply, "Makan & Minum") {
		t.Fatalf("expected fallback reply to reference real category 'Makan & Minum', got %q", resFallback.Reply)
	}

	// 2. Gemini 2.5 Pro mock mode
	tools.SetChatLLM(func(_ context.Context, _ string, _ []ChatHistoryItem, snap map[string]any) (*ChatLLMResult, error) {
		if snap["topCategories"] == nil {
			t.Fatal("expected topCategories in live financial snapshot")
		}
		return &ChatLLMResult{
			Intent: "question",
			Reply:  "Pos paling realistis dikurangi adalah Makan & Minum karena melewati anggaran.",
			Model:  "gemini-2.5-pro",
		}, nil
	})
	resPro, err := tools.AIChatWithHistory(context.Background(), famID, prompt, nil)
	if err != nil {
		t.Fatalf("AIChat pro failed: %v", err)
	}
	if resPro.DraftTransaction != nil || resPro.RequiresConfirmation || resPro.Model != "gemini-2.5-pro" {
		t.Fatalf("unexpected pro consultation response: %+v", resPro)
	}
}

func TestAIChatGeminiProRecordTransaction(t *testing.T) {
	_, _, tools, famID := seedAdvisorFixture(t)
	tools.SetChatLLM(func(_ context.Context, _ string, _ []ChatHistoryItem, _ map[string]any) (*ChatLLMResult, error) {
		return &ChatLLMResult{
			Intent: "record_transaction",
			Reply:  "Siap, saya siapkan draf kopi 45rb.",
			Model:  "gemini-2.5-pro",
			Transaction: &DraftTransaction{
				Type:            "expense",
				Book:            "keluarga",
				Amount:          45000,
				Category:        "Makan & Minum",
				AllocationGroup: "wants",
				WalletName:      "GoPay",
				Note:            "beli kopi",
			},
		}, nil
	})

	res, err := tools.AIChatWithHistory(context.Background(), famID, "beli kopi 45rb gopay", nil)
	if err != nil {
		t.Fatalf("AIChat record failed: %v", err)
	}
	if res.DraftTransaction == nil || !res.RequiresConfirmation || res.DraftTransaction.Amount != 45000 || res.Model != "gemini-2.5-pro" {
		t.Fatalf("unexpected draft transaction response: %+v", res)
	}
}
