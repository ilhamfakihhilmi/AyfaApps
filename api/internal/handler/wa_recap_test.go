package handler

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/config"
	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/service"
)

func setupWARecapTestRouter(llm service.WARecapLLMFunc) (*gin.Engine, repository.Store) {
	gin.SetMode(gin.TestMode)
	sum := sha256.Sum256([]byte("test-key-32-bytes-long-for-aes256"))
	cfg := &config.Config{
		AppMode:              "dev",
		CORSOrigin:           "http://localhost:5173",
		EncryptionKey:        sum[:],
		PrivateSessionSecret: "test-session-secret",
		GeminiModel:          "gemini-2.5-pro",
	}
	store := repository.NewMemoryStore("", true)
	fin := service.NewFinanceService(store)
	fam := service.NewFamilyService(store)
	prv := service.NewPrivateService(store, cfg.EncryptionKey, cfg.PrivateSessionSecret)
	tools := service.NewToolsService(store, fin, "")
	tools.SetGeminiModel(cfg.GeminiModel)
	tools.SetWARecapLLM(llm)
	child := service.NewChildService(store, fin)
	h := NewAPIHandler(cfg.AppMode, store, fin, fam, prv, tools, child)

	r := gin.New()
	famGrp := r.Group("/api/v1/families/:familyId")
	famGrp.Use(func(c *gin.Context) {
		u, _ := store.GetUser(c.Request.Context(), "uid-fakih")
		c.Set("ayfa_user", u)
		c.Next()
	})
	famGrp.POST("/ai/wa-recap/parse", h.ParseWARecap)
	famGrp.POST("/ai/wa-recap/confirm", h.ConfirmWARecap)
	famGrp.GET("/ai/category-rules", h.ListCategoryRules)
	famGrp.DELETE("/ai/category-rules/:keyword", h.DeleteCategoryRule)
	return r, store
}

func TestWARecapParseValidateConfirmAndLearn(t *testing.T) {
	// Mock Gemini Pro returning comma-bugged amount (25 instead of 25000), valid dates & empty dates, subtotal match & mismatch, unclear row
	mockLLM := func(_ context.Context, rawText string, rules map[string]string, _ []domain.Wallet) ([]service.WARecapRawItem, string, error) {
		if strings.Contains(rawText, "95,000") {
			return []service.WARecapRawItem{
				{Date: "", Description: "Beli popok M 2 pack", Amount: 95000, Type: "expense", Category: "Lainnya", Section: "", SourceLine: "Beli popok M 2 pack 95,000", Note: ""},
			}, "gemini-2.5-pro", nil
		}
		return []service.WARecapRawItem{
			{Date: "2026-12-20", Description: "Beli kopi susu", Amount: 25, Type: "expense", Category: "Makan & Minum", Section: "PENGELUARAN", SourceLine: "2026-12-20 Beli kopi susu 25,000", Note: ""},
			{Date: "", Description: "Popok bayi", Amount: 1250000, Type: "expense", Category: "Belanja", Section: "PENGELUARAN", SourceLine: "Popok bayi 1,250,000", Note: ""},
			{Date: "", Description: "Subtotal Pengeluaran", Amount: 1275000, Type: "subtotal", Category: "Subtotal", Section: "PENGELUARAN", SourceLine: "Subtotal Pengeluaran 1,275,000", Note: ""},
			{Date: "", Description: "Gaji sampingan", Amount: 500000, Type: "income", Category: "Gaji", Section: "PEMASUKAN", SourceLine: "Gaji sampingan 500,000", Note: ""},
			{Date: "", Description: "Subtotal Pemasukan", Amount: 600000, Type: "subtotal", Category: "Subtotal", Section: "PEMASUKAN", SourceLine: "Subtotal Pemasukan 600,000", Note: ""},
			{Date: "", Description: "Talangan Budi", Amount: 100000, Type: "receivable", Category: "Piutang", Section: "PIUTANG", SourceLine: "Talangan Budi 100,000", Note: "Budi"},
			{Date: "", Description: "Transfer tabungan", Amount: 200000, Type: "transfer", Category: "Transfer", Section: "TRANSFER", SourceLine: "Transfer tabungan 200,000", Note: ""},
			{Date: "", Description: "Bayar apaan ya lupa", Amount: 0, Type: "unclear", Category: "Perlu Dicek", Section: "", SourceLine: "Bayar apaan ya lupa", Note: "Nominal kosong"},
		}, "gemini-2.5-pro", nil
	}

	r, store := setupWARecapTestRouter(mockLLM)
	famID := "fam-ayfa-demo"
	wallets, _ := store.ListWallets(context.Background(), famID, false)
	if len(wallets) < 2 {
		t.Fatalf("expected at least 2 seeded wallets")
	}
	w1, w2 := wallets[0].ID, wallets[1].ID
	txBefore, _ := store.ListTransactions(context.Background(), famID, false)

	recapText := "PENGELUARAN:\n2026-12-20 Beli kopi susu 25,000\nPopok bayi 1,250,000\nSubtotal Pengeluaran 1,275,000\nPEMASUKAN:\nGaji sampingan 500,000\nSubtotal Pemasukan 600,000\nPIUTANG:\nTalangan Budi 100,000\nTRANSFER:\nTransfer tabungan 200,000\nBayar apaan ya lupa"

	// 1. Parse recap
	wParse := doJSON(r, "POST", "/api/v1/families/"+famID+"/ai/wa-recap/parse", "", "", map[string]any{"text": recapText})
	if wParse.Code != http.StatusOK {
		t.Fatalf("parse failed: %d %s", wParse.Code, wParse.Body.String())
	}
	var parseRes struct {
		Data service.WARecapParseResponse `json:"data"`
	}
	if err := json.Unmarshal(wParse.Body.Bytes(), &parseRes); err != nil {
		t.Fatalf("unmarshal parse response: %v", err)
	}
	pd := parseRes.Data

	// Comma-thousands guard fixed 25 -> 25000
	if pd.Items[0].Amount != 25000 {
		t.Fatalf("expected comma-thousands guard to fix 25 -> 25000, got %d", pd.Items[0].Amount)
	}
	// Missing date must stay empty (never fabricated)
	if pd.Items[1].Date != "" {
		t.Fatalf("expected missing date to stay empty, got %q", pd.Items[1].Date)
	}
	// Unclear row must NOT be auto-selected
	if pd.Items[7].Type != "unclear" || pd.Items[7].Selected {
		t.Fatalf("expected unclear row unselected, got %+v", pd.Items[7])
	}
	// Subtotal reconciliation: 1 matched (1,275,000), 1 mismatched (600,000 vs 500,000 -> diff 100,000)
	if len(pd.SubtotalChecks) != 2 {
		t.Fatalf("expected 2 subtotal checks, got %d", len(pd.SubtotalChecks))
	}
	if !pd.SubtotalChecks[0].Matched || pd.SubtotalChecks[0].Difference != 0 {
		t.Fatalf("expected first subtotal matched, got %+v", pd.SubtotalChecks[0])
	}
	if pd.SubtotalChecks[1].Matched || pd.SubtotalChecks[1].Difference != 100000 {
		t.Fatalf("expected second subtotal mismatch diff=100000, got %+v", pd.SubtotalChecks[1])
	}
	// Read-only parse guarantee
	txAfterParse, _ := store.ListTransactions(context.Background(), famID, false)
	if len(txAfterParse) != len(txBefore) {
		t.Fatalf("parse must NOT write transactions before confirmation")
	}

	// 2. Reject confirming unclear row
	wBadConfirm := doJSON(r, "POST", "/api/v1/families/"+famID+"/ai/wa-recap/confirm", "", "", map[string]any{
		"recapHash":       pd.RecapHash,
		"defaultWalletId": w1,
		"items": []map[string]any{
			{"index": 7, "description": "Ambigu", "amount": 5000, "type": "unclear", "category": "Perlu Dicek"},
		},
	})
	if wBadConfirm.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting unclear row confirmation, got %d", wBadConfirm.Code)
	}

	// 3. Confirm valid edited rows (correcting "Popok bayi" category -> "Kebutuhan Bayi")
	wConfirm := doJSON(r, "POST", "/api/v1/families/"+famID+"/ai/wa-recap/confirm", "", "", map[string]any{
		"recapHash":       pd.RecapHash,
		"defaultWalletId": w1,
		"defaultDate":     "2026-12-27",
		"items": []map[string]any{
			{"index": 0, "date": "2026-12-20", "description": "Beli kopi susu", "amount": 25000, "type": "expense", "category": "Makan & Minum", "originalCategory": "Makan & Minum", "walletId": w1},
			{"index": 1, "date": "2026-12-27", "description": "Popok bayi", "amount": 1250000, "type": "expense", "category": "Kebutuhan Bayi", "originalCategory": "Belanja", "learnKeyword": "popok", "walletId": w1},
			{"index": 3, "date": "2026-12-27", "description": "Gaji sampingan", "amount": 500000, "type": "income", "category": "Gaji", "originalCategory": "Gaji", "walletId": w1},
			{"index": 5, "date": "2026-12-27", "description": "Talangan Budi", "amount": 100000, "type": "receivable", "category": "Piutang", "originalCategory": "Piutang", "note": "Budi"},
			{"index": 6, "date": "2026-12-27", "description": "Transfer tabungan", "amount": 200000, "type": "transfer", "category": "Transfer", "originalCategory": "Transfer", "walletId": w1, "toWalletId": w2},
		},
	})
	if wConfirm.Code != http.StatusCreated {
		t.Fatalf("confirm failed: %d %s", wConfirm.Code, wConfirm.Body.String())
	}
	var confRes struct {
		Data service.WARecapConfirmResult `json:"data"`
	}
	_ = json.Unmarshal(wConfirm.Body.Bytes(), &confRes)
	if confRes.Data.SavedTransactions != 4 || confRes.Data.SavedReceivables != 1 {
		t.Fatalf("expected 4 txs + 1 receivable, got %+v", confRes.Data)
	}
	if confRes.Data.LearnedRules["popok"] != "Kebutuhan Bayi" {
		t.Fatalf("expected learned rule popok -> Kebutuhan Bayi, got %+v", confRes.Data.LearnedRules)
	}

	// 4. Re-pasting the SAME recap flags rekapDuplicate and possibleDuplicate (unchecked)
	wRepaste := doJSON(r, "POST", "/api/v1/families/"+famID+"/ai/wa-recap/parse", "", "", map[string]any{"text": recapText})
	var repasteRes struct {
		Data service.WARecapParseResponse `json:"data"`
	}
	_ = json.Unmarshal(wRepaste.Body.Bytes(), &repasteRes)
	if !repasteRes.Data.RekapDuplicate || !repasteRes.Data.Items[0].PossibleDuplicate || repasteRes.Data.Items[0].Selected {
		t.Fatalf("expected re-pasted recap flagged as duplicate & unselected, got dup=%v item0=%+v", repasteRes.Data.RekapDuplicate, repasteRes.Data.Items[0])
	}

	// 5. New recap with "popok" automatically applies learned rule "Kebutuhan Bayi"
	wNew := doJSON(r, "POST", "/api/v1/families/"+famID+"/ai/wa-recap/parse", "", "", map[string]any{"text": "Beli popok M 2 pack 95,000"})
	var newRes struct {
		Data service.WARecapParseResponse `json:"data"`
	}
	_ = json.Unmarshal(wNew.Body.Bytes(), &newRes)
	if newRes.Data.Items[0].Category != "Kebutuhan Bayi" || newRes.Data.Items[0].CategoryRuleApplied != "popok" {
		t.Fatalf("expected learned rule popok -> Kebutuhan Bayi applied, got %+v", newRes.Data.Items[0])
	}

	// 6. List and delete learned category rules
	wRules := doJSON(r, "GET", "/api/v1/families/"+famID+"/ai/category-rules", "", "", nil)
	if !strings.Contains(wRules.Body.String(), "Kebutuhan Bayi") {
		t.Fatalf("expected category rule in GET list, got %s", wRules.Body.String())
	}
	wDel := doJSON(r, "DELETE", "/api/v1/families/"+famID+"/ai/category-rules/popok", "", "", nil)
	if wDel.Code != http.StatusOK || strings.Contains(wDel.Body.String(), "Kebutuhan Bayi") {
		t.Fatalf("expected rule deleted, got %d %s", wDel.Code, wDel.Body.String())
	}
}
