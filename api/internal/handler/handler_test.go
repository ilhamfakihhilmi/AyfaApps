package handler

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/config"
	"ayfa-api/internal/repository"
)

func setupTestRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	key := sha256.Sum256([]byte("test-key"))
	cfg := &config.Config{
		AppMode:              "dev",
		CORSOrigin:           "*",
		EncryptionKey:        key[:],
		PrivateSessionSecret: "test-session-secret",
	}
	store := repository.NewMemoryStore("", true)
	return BuildRouter(cfg, store, nil)
}

func doJSON(r *gin.Engine, method, path, token, privateSession string, body any) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if privateSession != "" {
		req.Header.Set("X-Private-Session", privateSession)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestSecurityFamilyIsolation(t *testing.T) {
	r := setupTestRouter()

	// Outsider Raka MUST get 403 reading Fakih & Intan's family data.
	w := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/dashboard", "dev:uid-tamu", "", nil)
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider, got %d (%s)", w.Code, w.Body.String())
	}

	// Fakih MUST get 200.
	w2 := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/dashboard", "dev:uid-fakih", "", nil)
	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200 for member, got %d", w2.Code)
	}
}

func TestPrivateIsolationAcrossPartners(t *testing.T) {
	r := setupTestRouter()

	// Fakih sets up PIN and saves a private note.
	wSetup := doJSON(r, "POST", "/api/v1/private/pin/setup", "dev:uid-fakih", "", map[string]string{"pin": "112233"})
	if wSetup.Code != http.StatusOK {
		t.Fatalf("setup PIN failed: %d %s", wSetup.Code, wSetup.Body.String())
	}
	var setupRes struct {
		Data struct {
			SessionToken string `json:"sessionToken"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wSetup.Body.Bytes(), &setupRes)
	fakihToken := setupRes.Data.SessionToken

	wCreate := doJSON(r, "POST", "/api/v1/private/items", "dev:uid-fakih", fakihToken, map[string]any{
		"kind": "note", "title": "RahasiaKado", "content": "Kalung emas", "amount": 2500000,
	})
	if wCreate.Code != http.StatusCreated {
		t.Fatalf("create private item failed: %d %s", wCreate.Code, wCreate.Body.String())
	}

	// Partner Intan cannot reuse Fakih's session token.
	wReuse := doJSON(r, "GET", "/api/v1/private/items", "dev:uid-intan", fakihToken, nil)
	if wReuse.Code != http.StatusForbidden {
		t.Fatalf("partner must NOT reuse Fakih private session token, got %d", wReuse.Code)
	}

	// Global family search MUST NOT return private items.
	wSearch := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/search?q=RahasiaKado", "dev:uid-intan", "", nil)
	if bytes.Contains(wSearch.Body.Bytes(), []byte("RahasiaKado")) {
		t.Fatalf("private item leaked into family search!")
	}
}

func TestAIChatAndReceiptRequireConfirmation(t *testing.T) {
	r := setupTestRouter()

	wBefore := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/transactions", "dev:uid-fakih", "", nil)
	var before struct{ Data []map[string]any }
	_ = json.Unmarshal(wBefore.Body.Bytes(), &before)

	wAI := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/ai/chat", "dev:uid-fakih", "", map[string]string{
		"message": "beli kopi 45rb gopay",
	})
	if wAI.Code != http.StatusOK {
		t.Fatalf("ai chat failed: %d %s", wAI.Code, wAI.Body.String())
	}
	var aiRes struct {
		Data struct {
			RequiresConfirmation bool `json:"requiresConfirmation"`
			DraftTransaction     *struct {
				Amount int64 `json:"amount"`
			} `json:"draftTransaction"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wAI.Body.Bytes(), &aiRes)
	if !aiRes.Data.RequiresConfirmation || aiRes.Data.DraftTransaction == nil || aiRes.Data.DraftTransaction.Amount != 45000 {
		t.Fatalf("expected AI draft 45000 requiring confirmation, got %s", wAI.Body.String())
	}

	// Transaction count must NOT change until user explicitly saves.
	wAfter := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/transactions", "dev:uid-fakih", "", nil)
	var after struct{ Data []map[string]any }
	_ = json.Unmarshal(wAfter.Body.Bytes(), &after)
	if len(after.Data) != len(before.Data) {
		t.Fatalf("AI chat must never auto-save transactions: before=%d after=%d", len(before.Data), len(after.Data))
	}
}

func TestOfflineSyncDeduplicates(t *testing.T) {
	r := setupTestRouter()
	payload := map[string]any{
		"transactions": []map[string]any{
			{"clientTxId": "sync-id-1", "type": "expense", "walletId": "wal-gopay", "category": "Makan", "amount": 25000, "note": "Bakso"},
			{"clientTxId": "sync-id-1", "type": "expense", "walletId": "wal-gopay", "category": "Makan", "amount": 25000, "note": "Bakso"},
		},
	}
	w := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/transactions/sync", "dev:uid-fakih", "", payload)
	if w.Code != http.StatusOK {
		t.Fatalf("sync failed: %d %s", w.Code, w.Body.String())
	}
	var res struct {
		Data struct {
			CreatedCount int `json:"createdCount"`
			Deduplicated int `json:"deduplicated"`
		} `json:"data"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if res.Data.CreatedCount != 1 || res.Data.Deduplicated != 1 {
		t.Fatalf("expected 1 created & 1 deduplicated, got %+v", res.Data)
	}
}

func TestCreateTransactionAllTypes(t *testing.T) {
	r := setupTestRouter()

	getBalance := func(walletID string) int64 {
		w := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/wallets", "dev:uid-fakih", "", nil)
		if w.Code != http.StatusOK {
			t.Fatalf("list wallets failed: %d %s", w.Code, w.Body.String())
		}
		var res struct {
			Data []struct {
				ID      string `json:"id"`
				Balance int64  `json:"balance"`
			} `json:"data"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &res)
		for _, wl := range res.Data {
			if wl.ID == walletID {
				return wl.Balance
			}
		}
		t.Fatalf("wallet %s not found", walletID)
		return 0
	}

	bcaStart := getBalance("wal-bca")
	gopayStart := getBalance("wal-gopay")

	// 1. Expense (Keluar)
	wExp := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/transactions", "dev:uid-fakih", "", map[string]any{
		"type":            "expense",
		"book":            "keluarga",
		"walletId":        "wal-bca",
		"toWalletId":      "",
		"category":        "Belanja Bulanan",
		"allocationGroup": "needs",
		"amount":          100000,
		"note":            "Tes keluar",
		"date":            "2026-12-26",
		"clientTxId":      "tx-all-exp-1",
	})
	if wExp.Code != http.StatusCreated {
		t.Fatalf("expense failed: %d %s", wExp.Code, wExp.Body.String())
	}
	if got := getBalance("wal-bca"); got != bcaStart-100000 {
		t.Fatalf("expected BCA %d after expense, got %d", bcaStart-100000, got)
	}

	// 2. Income (Masuk)
	wInc := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/transactions", "dev:uid-fakih", "", map[string]any{
		"type":            "income",
		"book":            "keluarga",
		"walletId":        "wal-bca",
		"toWalletId":      "",
		"category":        "Bonus",
		"allocationGroup": "needs",
		"amount":          250000,
		"note":            "Tes masuk",
		"date":            "2026-12-26",
		"clientTxId":      "tx-all-inc-1",
	})
	if wInc.Code != http.StatusCreated {
		t.Fatalf("income failed: %d %s", wInc.Code, wInc.Body.String())
	}
	if got := getBalance("wal-bca"); got != bcaStart-100000+250000 {
		t.Fatalf("expected BCA %d after income, got %d", bcaStart-100000+250000, got)
	}

	// 3. Transfer (Transfer antar-wallet)
	wTrf := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/transactions", "dev:uid-fakih", "", map[string]any{
		"type":            "transfer",
		"book":            "keluarga",
		"walletId":        "wal-bca",
		"toWalletId":      "wal-gopay",
		"category":        "Transfer",
		"allocationGroup": "savings",
		"amount":          50000,
		"note":            "Tes transfer",
		"date":            "2026-12-26",
		"clientTxId":      "tx-all-trf-1",
	})
	if wTrf.Code != http.StatusCreated {
		t.Fatalf("transfer failed: %d %s", wTrf.Code, wTrf.Body.String())
	}
	if got := getBalance("wal-bca"); got != bcaStart-100000+250000-50000 {
		t.Fatalf("expected BCA %d after transfer, got %d", bcaStart-100000+250000-50000, got)
	}
	if got := getBalance("wal-gopay"); got != gopayStart+50000 {
		t.Fatalf("expected GoPay %d after transfer, got %d", gopayStart+50000, got)
	}

	// 4. Reject same-wallet transfer
	wBad := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/transactions", "dev:uid-fakih", "", map[string]any{
		"type":            "transfer",
		"book":            "keluarga",
		"walletId":        "wal-bca",
		"toWalletId":      "wal-bca",
		"category":        "Transfer",
		"allocationGroup": "savings",
		"amount":          10000,
		"date":            "2026-12-26",
		"clientTxId":      "tx-all-trf-bad",
	})
	if wBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for same-wallet transfer, got %d (%s)", wBad.Code, wBad.Body.String())
	}
}
