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

	"ayfa-api/internal/config"
	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/service"
)

func TestTxCaptureWebhookNotifyConfirmAndDismiss(t *testing.T) {
	sum := sha256.Sum256([]byte("test-key-32-bytes-long-for-aes256"))
	cfg := &config.Config{
		AppMode:              "dev",
		CORSOrigin:           "http://localhost:5173",
		EncryptionKey:        sum[:],
		PrivateSessionSecret: "test-session-secret",
	}
	store := repository.NewMemoryStore("", true)
	pusher := &mockFCMPusher{}
	r := BuildRouterWithMessaging(cfg, store, nil, pusher)

	fakihTok := "dev:uid-fakih"
	famID := "fam-ayfa-demo"

	// Register device token for Fakih to verify safe lock-screen push
	_ = doJSON(r, "POST", "/api/v1/me/devices", fakihTok, "", map[string]any{
		"deviceId": "fakih-hp", "token": "valid-tok", "platform": "android_pwa",
	})

	// 1. Get capture token & verify unauthenticated/wrong token rejected (401)
	wTok := doJSON(r, "GET", "/api/v1/me/capture-token", fakihTok, "", nil)
	if wTok.Code != http.StatusOK {
		t.Fatalf("get capture token failed: %d %s", wTok.Code, wTok.Body.String())
	}
	var tokRes struct {
		Data struct {
			Token string `json:"token"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wTok.Body.Bytes(), &tokRes)
	capToken := tokRes.Data.Token
	if len(capToken) < 16 {
		t.Fatalf("expected capture token, got %q", capToken)
	}

	ingest := func(token string, body map[string]any) *httptest.ResponseRecorder {
		b, _ := json.Marshal(body)
		req := httptest.NewRequest("POST", "/api/v1/ingest/transaction", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("X-Ayfa-Capture-Token", token)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	if wBad := ingest("wrong-tok", map[string]any{"uid": "uid-fakih", "familyId": famID, "text": "Bayar Rp25.000"}); wBad.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong capture token, got %d", wBad.Code)
	}

	// 2. OTP messages must be ignored strictly
	wOTP := ingest(capToken, map[string]any{
		"uid":       "uid-fakih",
		"familyId":  famID,
		"sourceApp": "GoPay",
		"title":     "Keamanan GoPay",
		"text":      "Kode OTP GoPay 123456 jangan berikan ke siapa pun.",
	})
	if wOTP.Code != http.StatusOK || !strings.Contains(wOTP.Body.String(), `"otp_ignored"`) {
		t.Fatalf("expected OTP ignored, got %d %s", wOTP.Code, wOTP.Body.String())
	}
	if list, _ := store.ListNotifications(context.Background(), "uid-fakih", 20); len(list) != 0 {
		t.Fatalf("OTP must not create any notification")
	}

	// 3. Valid GoPay notification creates tx_confirm notification + safe push (no auto-save!)
	txBefore, _ := store.ListTransactions(context.Background(), famID, false)
	wCap := ingest(capToken, map[string]any{
		"uid":       "uid-fakih",
		"familyId":  famID,
		"sourceApp": "GoPay",
		"title":     "Pembayaran berhasil!",
		"text":      "Mantaap, kamu baru aja bayar Rp25.000 ke Adit Adel Cell pakai GoPay.",
	})
	if wCap.Code != http.StatusOK {
		t.Fatalf("ingest failed: %d %s", wCap.Code, wCap.Body.String())
	}
	var capRes struct {
		Data service.TxCaptureResult `json:"data"`
	}
	_ = json.Unmarshal(wCap.Body.Bytes(), &capRes)
	notif := capRes.Data.Notification
	if notif == nil || notif.ActionType != "tx_confirm" || notif.ActionPayload["amount"] != "25000" {
		t.Fatalf("unexpected tx_confirm notification: %+v", notif)
	}
	if !strings.Contains(notif.Body, "memasukkan transaksi ini ke rekap transaksi AyFa") {
		t.Fatalf("expected AyFa confirmation prompt in body, got %q", notif.Body)
	}
	// Safe lock-screen push check
	lastPush := pusher.last()
	if strings.Contains(lastPush.Body, "Adit Adel Cell") || strings.Contains(lastPush.Body, "25.000") {
		t.Fatalf("lock-screen push leaked sensitive tx details: %+v", lastPush)
	}
	if lastPush.Data["openPath"] != "/?txNotif="+notif.ID {
		t.Fatalf("expected openPath /?txNotif=%s, got %q", notif.ID, lastPush.Data["openPath"])
	}
	// Must NOT have saved any transaction before user confirmation
	txMid, _ := store.ListTransactions(context.Background(), famID, false)
	if len(txMid) != len(txBefore) {
		t.Fatalf("transaction must NOT be saved before confirmation")
	}

	// Duplicate call within same minute is deduplicated
	wDup := ingest(capToken, map[string]any{
		"uid":       "uid-fakih",
		"familyId":  famID,
		"sourceApp": "GoPay",
		"title":     "Pembayaran berhasil!",
		"text":      "Mantaap, kamu baru aja bayar Rp25.000 ke Adit Adel Cell pakai GoPay.",
	})
	if !strings.Contains(wDup.Body.String(), `"deduplicated":true`) {
		t.Fatalf("expected deduplicated=true, got %s", wDup.Body.String())
	}

	// 4. Confirming ("Ya, Masukkan ke Rekap") saves transaction + learns category rule
	wConf := doJSON(r, "POST", "/api/v1/notifications/"+notif.ID+"/confirm-tx", fakihTok, "", map[string]any{
		"type":             "expense",
		"amount":           25000,
		"category":         "Pulsa & Paket Data",
		"originalCategory": notif.ActionPayload["originalCategory"],
		"learnKeyword":     "adit adel",
		"note":             "Adit Adel Cell",
	})
	if wConf.Code != http.StatusCreated {
		t.Fatalf("confirm-tx failed: %d %s", wConf.Code, wConf.Body.String())
	}
	txAfter, _ := store.ListTransactions(context.Background(), famID, false)
	if len(txAfter) != len(txBefore)+1 {
		t.Fatalf("expected +1 transaction after confirm-tx, before=%d after=%d", len(txBefore), len(txAfter))
	}
	nAfter, _ := store.GetNotification(context.Background(), "uid-fakih", notif.ID)
	if nAfter.Status != "done" {
		t.Fatalf("expected notification marked done, got %q", nAfter.Status)
	}
	famAfter, _ := store.GetFamily(context.Background(), famID)
	if famAfter.CategoryRules["adit adel"] != "Pulsa & Paket Data" {
		t.Fatalf("expected learned category rule saved, got %+v", famAfter.CategoryRules)
	}

	// 5. Simulate second notification and dismiss ("Tidak, Abaikan") -> 0 transactions created
	wSim := doJSON(r, "POST", "/api/v1/families/"+famID+"/ai/tx-capture/test", fakihTok, "", map[string]any{
		"sourceApp": "BCA",
		"title":     "Transfer Masuk",
		"text":      "Dana masuk Rp 150,000 dari Budi",
	})
	var simRes struct {
		Data service.TxCaptureResult `json:"data"`
	}
	_ = json.Unmarshal(wSim.Body.Bytes(), &simRes)
	notif2 := simRes.Data.Notification
	if notif2 == nil || notif2.ActionPayload["txType"] != "income" || notif2.ActionPayload["amount"] != "150000" {
		t.Fatalf("unexpected simulated income notif: %+v", notif2)
	}
	wDis := doJSON(r, "POST", "/api/v1/notifications/"+notif2.ID+"/action", fakihTok, "", map[string]any{"action": "dismiss"})
	if wDis.Code != http.StatusOK {
		t.Fatalf("dismiss failed: %d %s", wDis.Code, wDis.Body.String())
	}
	txFinal, _ := store.ListTransactions(context.Background(), famID, false)
	if len(txFinal) != len(txAfter) {
		t.Fatalf("dismiss must NOT create any transaction")
	}
	n2After, _ := store.GetNotification(context.Background(), "uid-fakih", notif2.ID)
	if n2After.Status != "cancelled" {
		t.Fatalf("expected dismissed notification status cancelled, got %q", n2After.Status)
	}
	_ = domain.Transaction{}
}
