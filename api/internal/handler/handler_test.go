package handler

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/config"
	"ayfa-api/internal/domain"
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
	// Seed an isolated outsider user/family solely for security tests.
	ctx := context.Background()
	now := time.Now()
	outsider := &domain.User{
		UID:         "uid-tamu",
		Email:       "tamu@test.local",
		DisplayName: "Tamu Uji",
		Role:        "Suami",
		FamilyID:    "fam-lain",
		Preferences: domain.UserPreferences{Theme: "light"},
		CreatedAt:   now,
	}
	_ = store.SaveUser(ctx, outsider)
	_ = store.CreateFamily(ctx, &domain.Family{
		ID:                   "fam-lain",
		Name:                 "Keluarga Uji Lain",
		Timezone:             "Asia/Jakarta",
		Currency:             "IDR",
		AllocationNeedsPct:   50,
		AllocationWantsPct:   30,
		AllocationSavingsPct: 20,
		CreatedBy:            outsider.UID,
		CreatedAt:            now,
	}, &domain.Member{
		UID:         outsider.UID,
		DisplayName: outsider.DisplayName,
		Email:       outsider.Email,
		Role:        outsider.Role,
		JoinedAt:    now,
	})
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

	// Outsider MUST get 403 reading Fakih & Intan's family data.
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

func TestUpdateHomeCardSettings(t *testing.T) {
	r := setupTestRouter()

	cover := "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/"
	wPut := doJSON(r, "PUT", "/api/v1/families/fam-ayfa-demo/settings", "dev:uid-fakih", "", map[string]any{
		"homeCard": map[string]any{
			"coverImage": cover,
			"greeting":   "Selamat pagi, Rumah Kita",
			"city":       "Bandung",
			"lat":        -6.9175,
			"lon":        107.6191,
			"widgets":    []string{"weather", "prayerTimes", "netCashflow", "monthlyExpense", "invalidWidget"},
		},
	})
	if wPut.Code != http.StatusOK {
		t.Fatalf("expected 200 updating homeCard, got %d (%s)", wPut.Code, wPut.Body.String())
	}

	// Verify persisted on /me and invalid widget filtered out
	wMe := doJSON(r, "GET", "/api/v1/me", "dev:uid-fakih", "", nil)
	if wMe.Code != http.StatusOK {
		t.Fatalf("expected 200 on /me, got %d", wMe.Code)
	}
	var meRes struct {
		Data struct {
			Family struct {
				HomeCard *struct {
					CoverImage string   `json:"coverImage"`
					City       string   `json:"city"`
					Widgets    []string `json:"widgets"`
				} `json:"homeCard"`
			} `json:"family"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wMe.Body.Bytes(), &meRes)
	hc := meRes.Data.Family.HomeCard
	if hc == nil || hc.CoverImage != cover || hc.City != "Bandung" || len(hc.Widgets) != 4 {
		t.Fatalf("unexpected homeCard on /me: %+v", hc)
	}
	hasPrayer := false
	for _, w := range hc.Widgets {
		if w == "prayerTimes" {
			hasPrayer = true
		}
		if w == "invalidWidget" {
			t.Fatalf("invalidWidget should have been filtered out: %+v", hc.Widgets)
		}
	}
	if !hasPrayer {
		t.Fatalf("expected prayerTimes widget to be preserved: %+v", hc.Widgets)
	}

	// Subsequent settings update without homeCard must preserve existing homeCard
	wName := doJSON(r, "PUT", "/api/v1/families/fam-ayfa-demo/settings", "dev:uid-fakih", "", map[string]any{
		"name": "Keluarga Fakih & Intan Baru",
	})
	if wName.Code != http.StatusOK {
		t.Fatalf("expected 200 updating name, got %d", wName.Code)
	}
	wMe2 := doJSON(r, "GET", "/api/v1/me", "dev:uid-fakih", "", nil)
	_ = json.Unmarshal(wMe2.Body.Bytes(), &meRes)
	if meRes.Data.Family.HomeCard == nil || meRes.Data.Family.HomeCard.CoverImage != cover {
		t.Fatalf("homeCard was wiped on partial settings update")
	}

	// Reject non-data-image cover
	wBadScheme := doJSON(r, "PUT", "/api/v1/families/fam-ayfa-demo/settings", "dev:uid-fakih", "", map[string]any{
		"homeCard": map[string]any{
			"coverImage": "https://evil.example/pic.jpg",
		},
	})
	if wBadScheme.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for non-data-image cover, got %d", wBadScheme.Code)
	}
}

func TestInvitePreviewAndDuplicateMemberGuard(t *testing.T) {
	r := setupTestRouter()

	// 1. Create invite from existing family member
	wInv := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/invites", "dev:uid-fakih", "", map[string]any{})
	if wInv.Code != http.StatusCreated {
		t.Fatalf("create invite failed: %d %s", wInv.Code, wInv.Body.String())
	}
	var invRes struct {
		Data struct {
			Code string `json:"code"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wInv.Body.Bytes(), &invRes)
	code := invRes.Data.Code

	// 2. Public preview returns familyName and valid=true
	wPrev := doJSON(r, "GET", "/api/v1/invites/preview?code="+code, "", "", nil)
	if wPrev.Code != http.StatusOK {
		t.Fatalf("preview invite failed: %d %s", wPrev.Code, wPrev.Body.String())
	}
	var prevRes struct {
		Data struct {
			FamilyName string `json:"familyName"`
			Valid      bool   `json:"valid"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wPrev.Body.Bytes(), &prevRes)
	if !prevRes.Data.Valid || prevRes.Data.FamilyName == "" {
		t.Fatalf("unexpected invite preview: %+v", prevRes.Data)
	}

	// 3. Existing member attempting to accept must NOT consume the invite
	wDup := doJSON(r, "POST", "/api/v1/invites/accept", "dev:uid-intan", "", map[string]any{"code": code})
	if wDup.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for duplicate member, got %d", wDup.Code)
	}
	wPrev2 := doJSON(r, "GET", "/api/v1/invites/preview?code="+code, "", "", nil)
	if wPrev2.Code != http.StatusOK {
		t.Fatalf("invite should remain valid after duplicate member guard, got %d", wPrev2.Code)
	}

	// 4. Register new account with role Anggota and accept invite successfully
	wReg := doJSON(r, "POST", "/api/v1/auth/dev-register", "", "", map[string]any{
		"displayName": "Nenek Siti",
		"email":       "nenek@ayfa.id",
		"role":        "Anggota",
		"password":    "rahasia123",
	})
	if wReg.Code != http.StatusCreated {
		t.Fatalf("register Anggota failed: %d %s", wReg.Code, wReg.Body.String())
	}
	var regRes struct {
		Data struct {
			Token string `json:"token"`
			User  struct {
				Role string `json:"role"`
			} `json:"user"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wReg.Body.Bytes(), &regRes)
	if regRes.Data.User.Role != "Anggota" {
		t.Fatalf("expected role Anggota, got %s", regRes.Data.User.Role)
	}
	wAcc := doJSON(r, "POST", "/api/v1/invites/accept", regRes.Data.Token, "", map[string]any{"code": code})
	if wAcc.Code != http.StatusOK {
		t.Fatalf("new member accept invite failed: %d %s", wAcc.Code, wAcc.Body.String())
	}

	// 5. Used invite is no longer valid on preview
	wPrev3 := doJSON(r, "GET", "/api/v1/invites/preview?code="+code, "", "", nil)
	if wPrev3.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after invite accepted, got %d", wPrev3.Code)
	}
}

func TestPasswordRequiredLoginAndSwitch(t *testing.T) {
	r := setupTestRouter()

	// 1. Register requires password >= 6 chars
	wShort := doJSON(r, "POST", "/api/v1/auth/dev-register", "", "", map[string]any{
		"displayName": "Ayah Baru",
		"email":       "ayah@rumah.id",
		"role":        "Suami",
		"password":    "123",
	})
	if wShort.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for short password, got %d", wShort.Code)
	}

	// 2. Register succeeds with valid password
	wReg := doJSON(r, "POST", "/api/v1/auth/dev-register", "", "", map[string]any{
		"displayName": "Ayah Baru",
		"email":       "ayah@rumah.id",
		"role":        "Suami",
		"password":    "sandi123",
	})
	if wReg.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", wReg.Code, wReg.Body.String())
	}
	var regRes struct {
		Data struct {
			Token string `json:"token"`
			User  struct {
				HasPassword bool `json:"hasPassword"`
			} `json:"user"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wReg.Body.Bytes(), &regRes)
	if !regRes.Data.User.HasPassword {
		t.Fatalf("expected hasPassword=true after register")
	}

	// 3. Duplicate email is rejected (409) instead of auto-login
	wDup := doJSON(r, "POST", "/api/v1/auth/dev-register", "", "", map[string]any{
		"displayName": "Ayah Duplikat",
		"email":       "ayah@rumah.id",
		"role":        "Suami",
		"password":    "sandi456",
	})
	if wDup.Code != http.StatusConflict {
		t.Fatalf("expected 409 for duplicate email, got %d", wDup.Code)
	}

	// 4. Health reports hasRegisteredUsers=true
	wHealth := doJSON(r, "GET", "/api/v1/health", "", "", nil)
	var healthRes struct {
		Data struct {
			HasRegisteredUsers bool `json:"hasRegisteredUsers"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wHealth.Body.Bytes(), &healthRes)
	if !healthRes.Data.HasRegisteredUsers {
		t.Fatalf("expected hasRegisteredUsers=true in health response")
	}

	// 5. Login with wrong password fails (401), correct succeeds (200)
	wWrong := doJSON(r, "POST", "/api/v1/auth/dev-login", "", "", map[string]any{
		"email":    "ayah@rumah.id",
		"password": "salahpassword",
	})
	if wWrong.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong password, got %d", wWrong.Code)
	}
	wOk := doJSON(r, "POST", "/api/v1/auth/dev-login", "", "", map[string]any{
		"email":    "ayah@rumah.id",
		"password": "sandi123",
	})
	if wOk.Code != http.StatusOK {
		t.Fatalf("expected 200 for correct password, got %d %s", wOk.Code, wOk.Body.String())
	}

	// 6. Change password requires currentPassword, then new password works
	wBadUpd := doJSON(r, "POST", "/api/v1/me/password", regRes.Data.Token, "", map[string]any{
		"currentPassword": "salah",
		"newPassword":     "baru1234",
	})
	if wBadUpd.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong currentPassword, got %d", wBadUpd.Code)
	}
	wUpd := doJSON(r, "POST", "/api/v1/me/password", regRes.Data.Token, "", map[string]any{
		"currentPassword": "sandi123",
		"newPassword":     "baru1234",
	})
	if wUpd.Code != http.StatusOK {
		t.Fatalf("expected 200 updating password, got %d %s", wUpd.Code, wUpd.Body.String())
	}
	wNewLogin := doJSON(r, "POST", "/api/v1/auth/dev-login", "", "", map[string]any{
		"email":    "ayah@rumah.id",
		"password": "baru1234",
	})
	if wNewLogin.Code != http.StatusOK {
		t.Fatalf("expected 200 logging in with new password, got %d", wNewLogin.Code)
	}
}

func TestUpdateProfileAndMemberSync(t *testing.T) {
	r := setupTestRouter()
	tok := "dev:uid-fakih"

	// 1. Update displayName, role, and avatarUrl
	sampleAvatar := "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
	w := doJSON(r, "PUT", "/api/v1/me/profile", tok, "", map[string]any{
		"displayName": "Fakih Hilmi",
		"role":        "Suami",
		"avatarUrl":   sampleAvatar,
	})
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 updating profile, got %d %s", w.Code, w.Body.String())
	}

	// 2. Verify /me reflects updated profile
	wMe := doJSON(r, "GET", "/api/v1/me", tok, "", nil)
	var meRes struct {
		Data struct {
			User domain.User `json:"user"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wMe.Body.Bytes(), &meRes)
	if meRes.Data.User.DisplayName != "Fakih Hilmi" || meRes.Data.User.AvatarURL != sampleAvatar {
		t.Fatalf("expected /me to return updated profile, got name=%q avatarLen=%d", meRes.Data.User.DisplayName, len(meRes.Data.User.AvatarURL))
	}

	// 3. Verify family members list is synced
	wMem := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/members", tok, "", nil)
	var memRes struct {
		Data []domain.Member `json:"data"`
	}
	_ = json.Unmarshal(wMem.Body.Bytes(), &memRes)
	found := false
	for _, m := range memRes.Data {
		if m.UID == "uid-fakih" {
			found = true
			if m.DisplayName != "Fakih Hilmi" || m.AvatarURL != sampleAvatar {
				t.Fatalf("expected member synced, got name=%q avatarLen=%d", m.DisplayName, len(m.AvatarURL))
			}
		}
	}
	if !found {
		t.Fatalf("member uid-fakih not found")
	}

	// 4. Clear avatarUrl with empty string
	wClr := doJSON(r, "PUT", "/api/v1/me/profile", tok, "", map[string]any{
		"avatarUrl": "",
	})
	if wClr.Code != http.StatusOK {
		t.Fatalf("expected 200 clearing avatar, got %d %s", wClr.Code, wClr.Body.String())
	}

	// 5. Reject invalid avatarUrl and too-short displayName
	if res := doJSON(r, "PUT", "/api/v1/me/profile", tok, "", map[string]any{"avatarUrl": "https://evil.com/x.png"}); res.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for non-data avatarUrl, got %d", res.Code)
	}
	if res := doJSON(r, "PUT", "/api/v1/me/profile", tok, "", map[string]any{"displayName": "A"}); res.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for short displayName, got %d", res.Code)
	}

	// 6. Verify empty invites & trash return JSON arrays [] (never null)
	wInv := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/invites", tok, "", nil)
	if !strings.Contains(wInv.Body.String(), `"data":[]`) {
		t.Fatalf("expected invites data to be [], got %s", wInv.Body.String())
	}
	wTrash := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/trash", tok, "", nil)
	if !strings.Contains(wTrash.Body.String(), `"data":[]`) {
		t.Fatalf("expected trash data to be [], got %s", wTrash.Body.String())
	}
}
