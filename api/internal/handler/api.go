package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"ayfa-api/internal/crypto"
	"ayfa-api/internal/domain"
	"ayfa-api/internal/middleware"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/service"
	"ayfa-api/internal/version"
)

type APIHandler struct {
	appMode          string
	cloudTasksSecret string
	store            repository.Store
	finance          *service.FinanceService
	family           *service.FamilyService
	private          *service.PrivateService
	tools            *service.ToolsService
	child            *service.ChildService
	notif            *service.NotificationService
	ibadah           *service.IbadahService
	backup           *service.BackupService
}

func NewAPIHandler(
	appMode string,
	store repository.Store,
	finance *service.FinanceService,
	family *service.FamilyService,
	private *service.PrivateService,
	tools *service.ToolsService,
	child *service.ChildService,
) *APIHandler {
	return &APIHandler{
		appMode: appMode,
		store:   store,
		finance: finance,
		family:  family,
		private: private,
		tools:   tools,
		child:   child,
	}
}

// --- Public & Auth Helpers ---

func isDemoUser(u domain.User) bool {
	return u.FamilyID == "fam-ayfa-demo" || u.UID == "uid-fakih" || u.UID == "uid-intan"
}

func (h *APIHandler) storageType() string {
	switch h.store.(type) {
	case *repository.PostgresStore:
		return "postgres"
	case *repository.FirestoreStore:
		return "firestore"
	default:
		return "memory"
	}
}

func (h *APIHandler) schemaVersion(ctx context.Context) int {
	if pg, ok := h.store.(*repository.PostgresStore); ok {
		return pg.SchemaVersion(ctx)
	}
	return 1
}

func (h *APIHandler) Health(c *gin.Context) {
	hasRegistered := false
	if h.appMode == "dev" {
		if users, err := h.store.ListDevUsers(c.Request.Context()); err == nil {
			for _, u := range users {
				if !isDemoUser(u) {
					hasRegistered = true
					break
				}
			}
		}
	}
	OK(c, gin.H{
		"status":             "ok",
		"app":                "AyFa",
		"mode":               h.appMode,
		"storage":            h.storageType(),
		"version":            version.Version,
		"apiVersion":         version.APIVersion,
		"schemaVersion":      h.schemaVersion(c.Request.Context()),
		"aiVisionEnabled":    h.tools.HasVisionAI(),
		"geminiModel":        h.tools.GeminiModel(),
		"webPushEnabled":     h.notif != nil && h.notif.HasWebPush(),
		"vapidPublicKey":     h.notif.VAPIDPublicKey(),
		"backupSupported":    h.backup != nil,
		"hasRegisteredUsers": hasRegistered,
		"time":               time.Now().Format(time.RFC3339),
	})
}

func (h *APIHandler) DevAccounts(c *gin.Context) {
	if h.appMode != "dev" {
		Fail(c, http.StatusNotFound, "NOT_FOUND", "Endpoint hanya tersedia pada mode dev")
		return
	}
	users, err := h.store.ListDevUsers(c.Request.Context())
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, users)
}

func (h *APIHandler) DevRegister(c *gin.Context) {
	if h.appMode != "dev" {
		Fail(c, http.StatusNotFound, "NOT_FOUND", "Endpoint hanya tersedia pada mode dev")
		return
	}
	var req struct {
		Email       string `json:"email"`
		DisplayName string `json:"displayName"`
		Role        string `json:"role"`
		Password    string `json:"password"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Email) == "" || strings.TrimSpace(req.DisplayName) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama dan email wajib diisi")
		return
	}
	if _, err := h.store.GetUserByEmail(c.Request.Context(), req.Email); err == nil {
		Fail(c, http.StatusConflict, "EMAIL_EXISTS", "Email sudah terdaftar. Silakan masuk dengan email dan kata sandi.")
		return
	}
	pwHash, err := crypto.HashPassword(req.Password)
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_PASSWORD", err.Error())
		return
	}
	role := strings.TrimSpace(req.Role)
	if role != "Suami" && role != "Istri" && role != "Anggota" {
		role = "Anggota"
	}
	u := &domain.User{
		UID:          "uid-" + uuid.NewString()[:8],
		Email:        strings.ToLower(strings.TrimSpace(req.Email)),
		DisplayName:  strings.TrimSpace(req.DisplayName),
		Role:         role,
		PasswordHash: pwHash,
		HasPassword:  true,
		Preferences:  domain.UserPreferences{Theme: "light", SimpleMode: false},
		CreatedAt:    time.Now(),
	}
	if err := h.store.SaveUser(c.Request.Context(), u); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	Created(c, gin.H{"token": "dev:" + u.UID, "user": u})
}

func (h *APIHandler) DevLogin(c *gin.Context) {
	if h.appMode != "dev" {
		Fail(c, http.StatusNotFound, "NOT_FOUND", "Endpoint hanya tersedia pada mode dev")
		return
	}
	var req struct {
		Email        string `json:"email"`
		Password     string `json:"password"`
		SetupIfEmpty bool   `json:"setupIfEmpty"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Email) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Email wajib diisi")
		return
	}
	u, err := h.store.GetUserByEmail(c.Request.Context(), req.Email)
	if err != nil {
		Fail(c, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Email atau kata sandi salah")
		return
	}
	if u.PasswordHash == "" {
		if req.SetupIfEmpty {
			pwHash, hashErr := crypto.HashPassword(req.Password)
			if hashErr != nil {
				Fail(c, http.StatusBadRequest, "INVALID_PASSWORD", hashErr.Error())
				return
			}
			u.PasswordHash = pwHash
			u.HasPassword = true
			if err := h.store.SaveUser(c.Request.Context(), u); err != nil {
				Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
				return
			}
			OK(c, gin.H{"token": "dev:" + u.UID, "user": u, "passwordSet": true})
			return
		}
		Fail(c, http.StatusConflict, "PASSWORD_NOT_SET", "Akun ini belum memiliki kata sandi. Buat kata sandi baru (minimal 6 karakter) untuk melanjutkan.")
		return
	}
	if !crypto.VerifyPassword(u.PasswordHash, req.Password) {
		Fail(c, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Email atau kata sandi salah")
		return
	}
	OK(c, gin.H{"token": "dev:" + u.UID, "user": u})
}

func (h *APIHandler) UpdatePassword(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format permintaan tidak valid")
		return
	}
	if u.PasswordHash != "" && !crypto.VerifyPassword(u.PasswordHash, req.CurrentPassword) {
		Fail(c, http.StatusUnauthorized, "INVALID_PASSWORD", "Kata sandi saat ini salah")
		return
	}
	pwHash, err := crypto.HashPassword(req.NewPassword)
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_PASSWORD", err.Error())
		return
	}
	u.PasswordHash = pwHash
	u.HasPassword = true
	if err := h.store.SaveUser(c.Request.Context(), u); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, gin.H{"updated": true, "hasPassword": true})
}

func (h *APIHandler) Me(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var fam *domain.Family
	if u.FamilyID != "" {
		var err error
		fam, err = h.store.GetFamily(c.Request.Context(), u.FamilyID)
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			if status.Code(err) == codes.ResourceExhausted || strings.Contains(strings.ToLower(err.Error()), "quota exceeded") {
				Fail(c, http.StatusServiceUnavailable, "QUOTA_EXCEEDED", "Kuota harian database Firebase sementara habis (reset otomatis pukul 15.00 WIB). Data Anda tetap aman, silakan coba lagi nanti.")
				return
			}
			Fail(c, http.StatusServiceUnavailable, "DB_UNAVAILABLE", "Gagal memuat data ruang keluarga sementara. Silakan coba lagi beberapa saat.")
			return
		}
	}
	OK(c, gin.H{
		"user":    u,
		"family":  fam,
		"mode":    h.appMode,
		"storage": h.storageType(),
	})
}

func (h *APIHandler) UpdateProfile(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		DisplayName *string `json:"displayName"`
		Role        *string `json:"role"`
		AvatarURL   *string `json:"avatarUrl"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data profil tidak valid")
		return
	}
	if req.DisplayName != nil {
		name := strings.TrimSpace(*req.DisplayName)
		if len([]rune(name)) < 2 || len([]rune(name)) > 60 {
			Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama panggilan harus 2–60 karakter")
			return
		}
		u.DisplayName = name
	}
	if req.Role != nil {
		role := strings.TrimSpace(*req.Role)
		if role != "Suami" && role != "Istri" && role != "Anggota" {
			Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Peran harus Suami, Istri, atau Anggota")
			return
		}
		u.Role = role
	}
	if req.AvatarURL != nil {
		avatar := strings.TrimSpace(*req.AvatarURL)
		if avatar != "" {
			if !strings.HasPrefix(avatar, "data:image/") || len(avatar) > 350000 {
				Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format atau ukuran foto profil tidak valid")
				return
			}
		}
		u.AvatarURL = avatar
	}
	if err := h.store.SaveUser(c.Request.Context(), u); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	if u.FamilyID != "" {
		_ = h.store.UpdateMemberProfile(c.Request.Context(), u.FamilyID, u.UID, u.DisplayName, u.Role, u.AvatarURL)
	}
	OK(c, u)
}

func (h *APIHandler) UpdatePreferences(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Theme      *string `json:"theme"`
		SimpleMode *bool   `json:"simpleMode"`
		FCMToken   string  `json:"fcmToken"`
		Role       string  `json:"role"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data preferensi tidak valid")
		return
	}
	if req.Theme != nil && (*req.Theme == "light" || *req.Theme == "dark") {
		u.Preferences.Theme = *req.Theme
	}
	if req.SimpleMode != nil {
		u.Preferences.SimpleMode = *req.SimpleMode
	}
	if req.Role == "Suami" || req.Role == "Istri" || req.Role == "Anggota" {
		u.Role = req.Role
	}
	if t := strings.TrimSpace(req.FCMToken); t != "" {
		exists := false
		for _, tok := range u.FCMTokens {
			if tok == t {
				exists = true
				break
			}
		}
		if !exists {
			u.FCMTokens = append(u.FCMTokens, t)
		}
	}
	if err := h.store.SaveUser(c.Request.Context(), u); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, u)
}

// --- Onboarding & Families ---

func (h *APIHandler) CreateFamily(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Name     string `json:"name"`
		Timezone string `json:"timezone"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format permintaan tidak valid")
		return
	}
	fam, err := h.family.CreateFamily(c.Request.Context(), u, req.Name, req.Timezone)
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAMILY_FAILED", err.Error())
		return
	}
	Created(c, fam)
}

func (h *APIHandler) PreviewInvite(c *gin.Context) {
	code := c.Query("code")
	inv, err := h.family.PreviewInvite(c.Request.Context(), code)
	if err != nil {
		Fail(c, http.StatusNotFound, "INVITE_INVALID", err.Error())
		return
	}
	OK(c, gin.H{
		"code":       inv.Code,
		"familyName": inv.FamilyName,
		"expiresAt":  inv.ExpiresAt,
		"valid":      true,
	})
}

func (h *APIHandler) AcceptInvite(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Code string `json:"code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Code) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Kode undangan wajib diisi")
		return
	}
	fam, err := h.family.AcceptInvite(c.Request.Context(), u, req.Code)
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVITE_INVALID", err.Error())
		return
	}
	OK(c, fam)
}

func (h *APIHandler) GetFamily(c *gin.Context) {
	fam, err := h.store.GetFamily(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	members, _ := h.store.ListMembers(c.Request.Context(), fam.ID)
	invites, _ := h.store.ListInvites(c.Request.Context(), fam.ID)
	OK(c, gin.H{"family": fam, "members": members, "invites": invites})
}

func (h *APIHandler) UpdateFamilySettings(c *gin.Context) {
	var req struct {
		Name                 string                 `json:"name"`
		Timezone             string                 `json:"timezone"`
		AllocationNeedsPct   int64                  `json:"allocationNeedsPct"`
		AllocationWantsPct   int64                  `json:"allocationWantsPct"`
		AllocationSavingsPct int64                  `json:"allocationSavingsPct"`
		HomeCard             *domain.HomeCardConfig `json:"homeCard"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Pengaturan tidak valid")
		return
	}
	fam, err := h.family.UpdateSettings(c.Request.Context(), c.Param("familyId"), service.FamilySettingsPatch{
		Name:                 req.Name,
		Timezone:             req.Timezone,
		AllocationNeedsPct:   req.AllocationNeedsPct,
		AllocationWantsPct:   req.AllocationWantsPct,
		AllocationSavingsPct: req.AllocationSavingsPct,
		HomeCard:             req.HomeCard,
	})
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, fam)
}

func (h *APIHandler) ListMembers(c *gin.Context) {
	members, err := h.store.ListMembers(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, members)
}

func (h *APIHandler) ListInvites(c *gin.Context) {
	invites, err := h.store.ListInvites(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, invites)
}

func (h *APIHandler) CreateInvite(c *gin.Context) {
	var req struct {
		InvitedEmail string `json:"invitedEmail"`
	}
	_ = c.ShouldBindJSON(&req)
	inv, err := h.family.CreateInvite(c.Request.Context(), c.Param("familyId"), req.InvitedEmail, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVITE_FAILED", err.Error())
		return
	}
	Created(c, inv)
}

// --- Real-time SSE Sync Stream ---

func (h *APIHandler) Stream(c *gin.Context) {
	familyID := c.Param("familyId")
	ch, unsub := h.store.Subscribe(familyID)
	defer unsub()

	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")

	// Send initial handshake comment
	_, _ = fmt.Fprintf(c.Writer, ": connected\n\n")
	c.Writer.Flush()

	heartbeat := time.NewTicker(25 * time.Second)
	defer heartbeat.Stop()

	ctx := c.Request.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case <-heartbeat.C:
			_, _ = fmt.Fprintf(c.Writer, ": ping\n\n")
			c.Writer.Flush()
		case evt, ok := <-ch:
			if !ok {
				return
			}
			raw, _ := json.Marshal(evt)
			_, _ = fmt.Fprintf(c.Writer, "event: sync\ndata: %s\n\n", raw)
			c.Writer.Flush()
		}
	}
}

// --- Dashboard & Reports ---

func (h *APIHandler) Dashboard(c *gin.Context) {
	month := c.Query("month")
	data, err := h.finance.ComputeDashboard(c.Request.Context(), c.Param("familyId"), month)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, data)
}

func (h *APIHandler) Reports(c *gin.Context) {
	month := c.Query("month")
	data, err := h.finance.ComputeReports(c.Request.Context(), c.Param("familyId"), month)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, data)
}

// --- Wallets ---

func (h *APIHandler) ListWallets(c *gin.Context) {
	items, err := h.store.ListWallets(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateWallet(c *gin.Context) {
	var w domain.Wallet
	if err := c.ShouldBindJSON(&w); err != nil || strings.TrimSpace(w.Name) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama wallet wajib diisi")
		return
	}
	if w.Currency == "" {
		w.Currency = "IDR"
	}
	if w.RateToIDR <= 0 {
		if w.Currency == "IDR" {
			w.RateToIDR = 1
		} else if w.Currency == "USD" {
			w.RateToIDR = 16000
		} else if w.Currency == "SGD" {
			w.RateToIDR = 12000
		} else {
			w.RateToIDR = 3500
		}
	}
	if w.Book != "usaha" {
		w.Book = "keluarga"
	}
	if w.Type == "" {
		w.Type = "bank"
	}
	w.ID = "wal-" + uuid.NewString()[:8]
	w.CreatedAt = time.Now()
	w.UpdatedAt = time.Now()
	if err := h.store.SaveWallet(c.Request.Context(), c.Param("familyId"), &w, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	Created(c, w)
}

func (h *APIHandler) UpdateWallet(c *gin.Context) {
	existing, err := h.store.GetWallet(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	var req domain.Wallet
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format wallet tidak valid")
		return
	}
	if strings.TrimSpace(req.Name) != "" {
		existing.Name = strings.TrimSpace(req.Name)
	}
	if req.Type != "" {
		existing.Type = req.Type
	}
	if req.Book == "keluarga" || req.Book == "usaha" {
		existing.Book = req.Book
	}
	existing.IsLiquid = req.IsLiquid
	if req.RateToIDR > 0 {
		existing.RateToIDR = req.RateToIDR
	}
	existing.UpdatedAt = time.Now()
	if err := h.store.SaveWallet(c.Request.Context(), c.Param("familyId"), existing, middleware.CurrentActor(c), "update"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, existing)
}

func (h *APIHandler) DeleteWallet(c *gin.Context) {
	existing, err := h.store.GetWallet(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	now := time.Now()
	existing.DeletedAt = &now
	if err := h.store.SaveWallet(c.Request.Context(), c.Param("familyId"), existing, middleware.CurrentActor(c), "delete"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

// --- Transactions ---

func (h *APIHandler) ListTransactions(c *gin.Context) {
	limitStr := strings.TrimSpace(c.Query("limit"))
	if c.Query("paginated") == "true" || c.Query("cursor") != "" || limitStr != "" {
		limit := 25
		if v, err := strconv.Atoi(limitStr); err == nil && v > 0 {
			limit = v
		}
		page, err := h.finance.QueryTransactionsPage(c.Request.Context(), c.Param("familyId"), service.TransactionFilter{
			Month:           c.Query("month"),
			Book:            c.Query("book"),
			Type:            c.Query("type"),
			Category:        c.Query("category"),
			WalletID:        c.Query("walletId"),
			CreatedBy:       c.Query("createdBy"),
			ReimburseStatus: c.Query("reimburse"),
			Query:           c.Query("q"),
			Cursor:          c.Query("cursor"),
			Limit:           limit,
		})
		if err != nil {
			Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
			return
		}
		OK(c, page)
		return
	}
	items, err := h.store.ListTransactions(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	book := strings.ToLower(c.Query("book"))
	txType := strings.ToLower(c.Query("type"))
	month := c.Query("month")
	cat := strings.ToLower(strings.TrimSpace(c.Query("category")))
	walletID := strings.TrimSpace(c.Query("walletId"))
	createdBy := strings.ToLower(strings.TrimSpace(c.Query("createdBy")))
	reimburseFilter := strings.ToLower(strings.TrimSpace(c.Query("reimburse")))
	q := strings.ToLower(strings.TrimSpace(c.Query("q")))
	out := make([]domain.Transaction, 0, len(items))
	for _, tx := range items {
		if book != "" && book != "all" && tx.Book != book {
			continue
		}
		if txType != "" && txType != "all" && tx.Type != txType {
			continue
		}
		if month != "" && month != "all" && !strings.HasPrefix(tx.Date, month) {
			continue
		}
		if cat != "" && cat != "all" && strings.ToLower(strings.TrimSpace(tx.Category)) != cat {
			continue
		}
		if walletID != "" && walletID != "all" && tx.WalletID != walletID && tx.ToWalletID != walletID {
			continue
		}
		if createdBy != "" && createdBy != "all" &&
			strings.ToLower(tx.CreatedBy) != createdBy &&
			strings.ToLower(strings.TrimSpace(tx.CreatedByName)) != createdBy {
			continue
		}
		if reimburseFilter != "" && reimburseFilter != "all" {
			st := strings.ToLower(strings.TrimSpace(tx.ReimburseStatus))
			switch reimburseFilter {
			case "any":
				if st == "" {
					continue
				}
			case "pending":
				if st != "pending" {
					continue
				}
			case "reimbursed":
				if st != "reimbursed" {
					continue
				}
			case "none":
				if st != "" {
					continue
				}
			}
		}
		if q != "" && !strings.Contains(strings.ToLower(tx.Category+" "+tx.Note+" "+tx.WalletName+" "+tx.ToWalletName+" "+tx.CreatedByName+" "+tx.RawText), q) {
			continue
		}
		out = append(out, tx)
	}
	OK(c, out)
}

func (h *APIHandler) UpdateTransaction(c *gin.Context) {
	var req struct {
		domain.Transaction
		LearnCategory bool   `json:"learnCategory"`
		LearnKeyword  string `json:"learnKeyword"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data transaksi tidak valid")
		return
	}
	updated, err := h.finance.UpdateTransaction(
		c.Request.Context(),
		c.Param("familyId"),
		c.Param("id"),
		&req.Transaction,
		req.LearnCategory,
		req.LearnKeyword,
		middleware.CurrentActor(c),
	)
	if err != nil {
		Fail(c, http.StatusBadRequest, "TX_UPDATE_FAILED", err.Error())
		return
	}
	OK(c, updated)
}

func (h *APIHandler) UpdateTransactionReimburse(c *gin.Context) {
	var req struct {
		ReimburseStatus string `json:"reimburseStatus"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Status talangan tidak valid")
		return
	}
	updated, err := h.finance.UpdateTransactionReimburseStatus(
		c.Request.Context(),
		c.Param("familyId"),
		c.Param("id"),
		req.ReimburseStatus,
		middleware.CurrentActor(c),
	)
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, repository.ErrNotFound) {
			status = http.StatusNotFound
		}
		Fail(c, status, "TX_REIMBURSE_FAILED", err.Error())
		return
	}
	OK(c, updated)
}

func (h *APIHandler) CreateTransaction(c *gin.Context) {
	var tx domain.Transaction
	if err := c.ShouldBindJSON(&tx); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data transaksi tidak valid")
		return
	}
	created, wasDup, err := h.finance.CreateTransaction(c.Request.Context(), c.Param("familyId"), &tx, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "TX_CREATE_FAILED", err.Error())
		return
	}
	if wasDup {
		OK(c, gin.H{"transaction": created, "deduplicated": true})
		return
	}
	Created(c, created)
}

func (h *APIHandler) SyncTransactions(c *gin.Context) {
	var req struct {
		Transactions []domain.Transaction `json:"transactions"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Daftar transaksi offline tidak valid")
		return
	}
	created, dedup, errs := h.finance.SyncOfflineTransactions(c.Request.Context(), c.Param("familyId"), req.Transactions, middleware.CurrentActor(c))
	OK(c, gin.H{
		"createdCount": len(created),
		"deduplicated": dedup,
		"created":      created,
		"errors":       errs,
	})
}

func (h *APIHandler) DeleteTransaction(c *gin.Context) {
	if err := h.store.SoftDeleteTransactionAtomic(c.Request.Context(), c.Param("familyId"), c.Param("id"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) BulkDeleteTransactions(c *gin.Context) {
	var req service.BulkDeleteTransactionsInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Parameter hapus transaksi tidak valid")
		return
	}
	res, err := h.finance.BulkDeleteTransactions(c.Request.Context(), c.Param("familyId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "BULK_DELETE_FAILED", err.Error())
		return
	}
	OK(c, res)
}

// --- Budgets, Bills, Debts, Goals, Assets ---

func (h *APIHandler) ListBudgets(c *gin.Context) {
	items, err := h.store.ListBudgets(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateBudget(c *gin.Context) {
	var b domain.Budget
	if err := c.ShouldBindJSON(&b); err != nil || strings.TrimSpace(b.Category) == "" || b.LimitAmount <= 0 {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Kategori dan batas anggaran wajib diisi")
		return
	}
	b.ID = "bgt-" + uuid.NewString()[:8]
	if b.Month == "" {
		b.Month = time.Now().Format("2006-01")
	}
	if b.AllocationGroup != "wants" && b.AllocationGroup != "savings" {
		b.AllocationGroup = "needs"
	}
	b.CreatedAt = time.Now()
	if err := h.store.SaveBudget(c.Request.Context(), c.Param("familyId"), &b, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	Created(c, b)
}

func (h *APIHandler) DeleteBudget(c *gin.Context) {
	items, _ := h.store.ListBudgets(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveBudget(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Anggaran tidak ditemukan")
}

func (h *APIHandler) ListBills(c *gin.Context) {
	items, err := h.store.ListBills(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateBill(c *gin.Context) {
	var b domain.Bill
	if err := c.ShouldBindJSON(&b); err != nil || strings.TrimSpace(b.Name) == "" || b.Amount <= 0 {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama dan nominal tagihan wajib diisi")
		return
	}
	b.ID = "bill-" + uuid.NewString()[:8]
	if b.DueDay <= 0 || b.DueDay > 31 {
		b.DueDay = 25
	}
	if b.Recurrence == "" {
		b.Recurrence = "monthly"
	}
	b.DueDate = fmt.Sprintf("%s-%02d", time.Now().Format("2006-01"), b.DueDay)
	b.CreatedAt = time.Now()
	if err := h.store.SaveBill(c.Request.Context(), c.Param("familyId"), &b, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	Created(c, b)
}

func (h *APIHandler) PayBill(c *gin.Context) {
	var req struct {
		WalletID string `json:"walletId"`
	}
	_ = c.ShouldBindJSON(&req)
	bill, tx, err := h.finance.PayBill(c.Request.Context(), c.Param("familyId"), c.Param("id"), req.WalletID, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "PAY_BILL_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"bill": bill, "transaction": tx})
}

func (h *APIHandler) DeleteBill(c *gin.Context) {
	b, err := h.store.GetBill(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	now := time.Now()
	b.DeletedAt = &now
	_ = h.store.SaveBill(c.Request.Context(), c.Param("familyId"), b, middleware.CurrentActor(c), "delete")
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListDebts(c *gin.Context) {
	items, err := h.store.ListDebts(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateDebt(c *gin.Context) {
	var d domain.Debt
	if err := c.ShouldBindJSON(&d); err != nil || strings.TrimSpace(d.Name) == "" || d.TotalAmount <= 0 {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama dan total nominal wajib diisi")
		return
	}
	d.ID = "debt-" + uuid.NewString()[:8]
	if d.RemainingAmount <= 0 {
		d.RemainingAmount = d.TotalAmount
	}
	if d.Direction != "owed" {
		d.Direction = "owe"
	}
	if d.Kind == "" {
		d.Kind = "cicilan"
	}
	if d.DueDay <= 0 || d.DueDay > 31 {
		d.DueDay = 25
	}
	d.CreatedAt = time.Now()
	if err := h.store.SaveDebt(c.Request.Context(), c.Param("familyId"), &d, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	Created(c, d)
}

func (h *APIHandler) PayDebt(c *gin.Context) {
	var req struct {
		WalletID string `json:"walletId"`
		Amount   int64  `json:"amount"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format pembayaran tidak valid")
		return
	}
	debt, tx, err := h.finance.PayDebt(c.Request.Context(), c.Param("familyId"), c.Param("id"), req.WalletID, req.Amount, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "PAY_DEBT_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"debt": debt, "transaction": tx})
}

func (h *APIHandler) DeleteDebt(c *gin.Context) {
	d, err := h.store.GetDebt(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	now := time.Now()
	d.DeletedAt = &now
	_ = h.store.SaveDebt(c.Request.Context(), c.Param("familyId"), d, middleware.CurrentActor(c), "delete")
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListGoals(c *gin.Context) {
	items, err := h.store.ListGoals(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	now := time.Now()
	for i := range items {
		items[i] = service.EnrichGoal(items[i], now)
	}
	OK(c, items)
}

func (h *APIHandler) CreateGoal(c *gin.Context) {
	var g domain.Goal
	if err := c.ShouldBindJSON(&g); err != nil || strings.TrimSpace(g.Name) == "" || g.TargetAmount <= 0 {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama dan target goal wajib diisi")
		return
	}
	g.ID = "goal-" + uuid.NewString()[:8]
	if g.Kind == "" {
		g.Kind = "tabungan"
	}
	g.CreatedAt = time.Now()
	if err := h.store.SaveGoal(c.Request.Context(), c.Param("familyId"), &g, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	Created(c, service.EnrichGoal(g, time.Now()))
}

func (h *APIHandler) ContributeGoal(c *gin.Context) {
	var req struct {
		WalletID string `json:"walletId"`
		Amount   int64  `json:"amount"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format setoran tidak valid")
		return
	}
	goal, err := h.finance.ContributeGoal(c.Request.Context(), c.Param("familyId"), c.Param("id"), req.WalletID, req.Amount, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CONTRIBUTE_FAILED", err.Error())
		return
	}
	OK(c, goal)
}

func (h *APIHandler) DeleteGoal(c *gin.Context) {
	g, err := h.store.GetGoal(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	now := time.Now()
	g.DeletedAt = &now
	_ = h.store.SaveGoal(c.Request.Context(), c.Param("familyId"), g, middleware.CurrentActor(c), "delete")
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListAssets(c *gin.Context) {
	items, err := h.store.ListAssets(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateAsset(c *gin.Context) {
	var a domain.Asset
	if err := c.ShouldBindJSON(&a); err != nil || strings.TrimSpace(a.Name) == "" || a.ValueAmount <= 0 {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama dan nilai aset wajib diisi")
		return
	}
	a.ID = "ast-" + uuid.NewString()[:8]
	if a.Kind == "" {
		a.Kind = "lainnya"
	}
	a.UpdatedAt = time.Now()
	if err := h.store.SaveAsset(c.Request.Context(), c.Param("familyId"), &a, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	Created(c, a)
}

func (h *APIHandler) DeleteAsset(c *gin.Context) {
	items, _ := h.store.ListAssets(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveAsset(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Aset tidak ditemukan")
}

// --- Calendar ---

func (h *APIHandler) ListEvents(c *gin.Context) {
	items, _ := h.store.ListEvents(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateEvent(c *gin.Context) {
	var e domain.Event
	if err := c.ShouldBindJSON(&e); err != nil || strings.TrimSpace(e.Title) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Judul agenda wajib diisi")
		return
	}
	e.ID = "evt-" + uuid.NewString()[:8]
	e.CreatedBy = middleware.CurrentUser(c).UID
	e.CreatedAt = time.Now()
	_ = h.store.SaveEvent(c.Request.Context(), c.Param("familyId"), &e, middleware.CurrentActor(c), "create")
	Created(c, e)
}
func (h *APIHandler) UpdateEvent(c *gin.Context) {
	items, _ := h.store.ListEvents(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			var req domain.Event
			if err := c.ShouldBindJSON(&req); err == nil {
				if req.Title != "" {
					items[i].Title = req.Title
				}
				items[i].SpentAmount = req.SpentAmount
				items[i].BudgetAmount = req.BudgetAmount
				if req.StartAt != "" {
					items[i].StartAt = req.StartAt
				}
				items[i].Location = req.Location
				items[i].Description = req.Description
				_ = h.store.SaveEvent(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "update")
				OK(c, items[i])
				return
			}
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Agenda tidak ditemukan")
}
func (h *APIHandler) DeleteEvent(c *gin.Context) {
	items, _ := h.store.ListEvents(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveEvent(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Agenda tidak ditemukan")
}
func (h *APIHandler) ExportICS(c *gin.Context) {
	ics, err := h.tools.ExportCalendarICS(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	c.Header("Content-Disposition", `attachment; filename="ayfa-kalender.ics"`)
	c.Data(http.StatusOK, "text/calendar; charset=utf-8", []byte(ics))
}

func (h *APIHandler) ListTasks(c *gin.Context) {
	items, _ := h.store.ListTasks(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateTask(c *gin.Context) {
	var t domain.Task
	if err := c.ShouldBindJSON(&t); err != nil || strings.TrimSpace(t.Title) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Judul tugas wajib diisi")
		return
	}
	t.ID = "tsk-" + uuid.NewString()[:8]
	if t.Priority == "" {
		t.Priority = "sedang"
	}
	t.CreatedAt = time.Now()
	_ = h.store.SaveTask(c.Request.Context(), c.Param("familyId"), &t, middleware.CurrentActor(c), "create")
	Created(c, t)
}
func (h *APIHandler) UpdateTask(c *gin.Context) {
	items, _ := h.store.ListTasks(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			var req struct {
				Completed *bool `json:"completed"`
			}
			_ = c.ShouldBindJSON(&req)
			if req.Completed != nil {
				items[i].Completed = *req.Completed
			}
			_ = h.store.SaveTask(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "update")
			OK(c, items[i])
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "To-Do tidak ditemukan")
}
func (h *APIHandler) DeleteTask(c *gin.Context) {
	items, _ := h.store.ListTasks(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveTask(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "To-Do tidak ditemukan")
}

func (h *APIHandler) ListShopping(c *gin.Context) {
	items, _ := h.store.ListShoppingItems(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateShopping(c *gin.Context) {
	var it domain.ShoppingItem
	if err := c.ShouldBindJSON(&it); err != nil || strings.TrimSpace(it.Name) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama barang wajib diisi")
		return
	}
	it.ID = "shp-" + uuid.NewString()[:8]
	if it.Category == "" {
		it.Category = "Dapur"
	}
	it.CreatedAt = time.Now()
	_ = h.store.SaveShoppingItem(c.Request.Context(), c.Param("familyId"), &it, middleware.CurrentActor(c), "create")
	Created(c, it)
}
func (h *APIHandler) UpdateShopping(c *gin.Context) {
	items, _ := h.store.ListShoppingItems(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			var req struct {
				Checked *bool `json:"checked"`
			}
			_ = c.ShouldBindJSON(&req)
			if req.Checked != nil {
				items[i].Checked = *req.Checked
			}
			_ = h.store.SaveShoppingItem(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "update")
			OK(c, items[i])
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Item belanja tidak ditemukan")
}
func (h *APIHandler) DeleteShopping(c *gin.Context) {
	items, _ := h.store.ListShoppingItems(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveShoppingItem(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Item belanja tidak ditemukan")
}

func (h *APIHandler) ListLinks(c *gin.Context) {
	items, _ := h.store.ListLinks(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateLink(c *gin.Context) {
	var l domain.LinkItem
	if err := c.ShouldBindJSON(&l); err != nil || strings.TrimSpace(l.Title) == "" || strings.TrimSpace(l.URL) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Judul dan URL wajib diisi")
		return
	}
	l.ID = "lnk-" + uuid.NewString()[:8]
	l.CreatedAt = time.Now()
	_ = h.store.SaveLink(c.Request.Context(), c.Param("familyId"), &l, middleware.CurrentActor(c), "create")
	Created(c, l)
}
func (h *APIHandler) DeleteLink(c *gin.Context) {
	items, _ := h.store.ListLinks(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveLink(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Link tidak ditemukan")
}

// --- Maintenance ---

func (h *APIHandler) ListVehicles(c *gin.Context) {
	items, _ := h.store.ListVehicles(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateVehicle(c *gin.Context) {
	var v domain.Vehicle
	if err := c.ShouldBindJSON(&v); err != nil || strings.TrimSpace(v.Name) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama kendaraan wajib diisi")
		return
	}
	v.ID = "veh-" + uuid.NewString()[:8]
	if v.Kind == "" {
		v.Kind = "mobil"
	}
	v.CreatedAt = time.Now()
	_ = h.store.SaveVehicle(c.Request.Context(), c.Param("familyId"), &v, middleware.CurrentActor(c), "create")
	Created(c, v)
}
func (h *APIHandler) UpdateVehicle(c *gin.Context) {
	v, err := h.store.GetVehicle(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	var req domain.Vehicle
	if err := c.ShouldBindJSON(&req); err == nil {
		if req.OdometerKm > 0 {
			v.OdometerKm = req.OdometerKm
		}
		if req.NextServiceKm > 0 {
			v.NextServiceKm = req.NextServiceKm
		}
		if req.NextServiceDate != "" {
			v.NextServiceDate = req.NextServiceDate
		}
		if req.TaxDueDate != "" {
			v.TaxDueDate = req.TaxDueDate
		}
		if req.STNKDueDate != "" {
			v.STNKDueDate = req.STNKDueDate
		}
	}
	_ = h.store.SaveVehicle(c.Request.Context(), c.Param("familyId"), v, middleware.CurrentActor(c), "update")
	OK(c, v)
}
func (h *APIHandler) DeleteVehicle(c *gin.Context) {
	v, err := h.store.GetVehicle(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	now := time.Now()
	v.DeletedAt = &now
	_ = h.store.SaveVehicle(c.Request.Context(), c.Param("familyId"), v, middleware.CurrentActor(c), "delete")
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListServiceLogs(c *gin.Context) {
	items, _ := h.store.ListServiceLogs(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateServiceLog(c *gin.Context) {
	var sl domain.ServiceLog
	if err := c.ShouldBindJSON(&sl); err != nil || strings.TrimSpace(sl.Description) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Deskripsi servis wajib diisi")
		return
	}
	sl.ID = "srv-" + uuid.NewString()[:8]
	if sl.ServiceDate == "" {
		sl.ServiceDate = time.Now().Format("2006-01-02")
	}
	if v, err := h.store.GetVehicle(c.Request.Context(), c.Param("familyId"), sl.VehicleID); err == nil {
		sl.VehicleName = v.Name
		if sl.OdometerKm > v.OdometerKm {
			v.OdometerKm = sl.OdometerKm
			_ = h.store.SaveVehicle(c.Request.Context(), c.Param("familyId"), v, middleware.CurrentActor(c), "update")
		}
	}
	sl.CreatedAt = time.Now()
	_ = h.store.SaveServiceLog(c.Request.Context(), c.Param("familyId"), &sl, middleware.CurrentActor(c), "create")
	Created(c, sl)
}
func (h *APIHandler) DeleteServiceLog(c *gin.Context) {
	items, _ := h.store.ListServiceLogs(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveServiceLog(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Riwayat servis tidak ditemukan")
}

func (h *APIHandler) ListHomeAssets(c *gin.Context) {
	items, _ := h.store.ListHomeAssets(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateHomeAsset(c *gin.Context) {
	var ha domain.HomeAsset
	if err := c.ShouldBindJSON(&ha); err != nil || strings.TrimSpace(ha.Name) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Nama aset rumah wajib diisi")
		return
	}
	ha.ID = "hme-" + uuid.NewString()[:8]
	if ha.Category == "" {
		ha.Category = "elektronik"
	}
	ha.CreatedAt = time.Now()
	_ = h.store.SaveHomeAsset(c.Request.Context(), c.Param("familyId"), &ha, middleware.CurrentActor(c), "create")
	Created(c, ha)
}
func (h *APIHandler) DeleteHomeAsset(c *gin.Context) {
	items, _ := h.store.ListHomeAssets(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			_ = h.store.SaveHomeAsset(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete")
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Aset rumah tidak ditemukan")
}

// --- Berdua (Shared Couple Data) ---

func (h *APIHandler) ConversationCards(c *gin.Context) {
	cat := strings.ToLower(strings.TrimSpace(c.Query("category")))
	if cat == "" || cat == "semua" {
		OK(c, DefaultConversationCards)
		return
	}
	var out []domain.ConversationCard
	for _, card := range DefaultConversationCards {
		if strings.ToLower(card.Category) == cat {
			out = append(out, card)
		}
	}
	OK(c, out)
}

func (h *APIHandler) ListJournals(c *gin.Context) {
	items, _ := h.store.ListJournals(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateJournal(c *gin.Context) {
	var j domain.Journal
	if err := c.ShouldBindJSON(&j); err != nil || strings.TrimSpace(j.Content) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Isi jurnal wajib ditulis")
		return
	}
	u := middleware.CurrentUser(c)
	j.ID = "jrn-" + uuid.NewString()[:8]
	if j.Title == "" {
		j.Title = "Refleksi Harian"
	}
	if j.Date == "" {
		j.Date = time.Now().Format("2006-01-02")
	}
	j.AuthorUID = u.UID
	j.AuthorName = u.DisplayName
	j.CreatedAt = time.Now()
	if err := h.store.SaveJournal(c.Request.Context(), c.Param("familyId"), &j, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "SAVE_FAILED", err.Error())
		return
	}
	Created(c, j)
}
func (h *APIHandler) UpdateJournal(c *gin.Context) {
	var req domain.Journal
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Content) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Isi jurnal wajib ditulis")
		return
	}
	items, _ := h.store.ListJournals(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			if strings.TrimSpace(req.Title) != "" {
				items[i].Title = strings.TrimSpace(req.Title)
			}
			items[i].Content = strings.TrimSpace(req.Content)
			if strings.TrimSpace(req.Mood) != "" {
				items[i].Mood = strings.TrimSpace(req.Mood)
			}
			if strings.TrimSpace(req.Date) != "" {
				items[i].Date = strings.TrimSpace(req.Date)
			}
			if err := h.store.SaveJournal(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "update"); err != nil {
				Fail(c, http.StatusInternalServerError, "UPDATE_FAILED", err.Error())
				return
			}
			OK(c, items[i])
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Jurnal tidak ditemukan")
}
func (h *APIHandler) DeleteJournal(c *gin.Context) {
	items, _ := h.store.ListJournals(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			if err := h.store.SaveJournal(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete"); err != nil {
				Fail(c, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
				return
			}
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Jurnal tidak ditemukan")
}

func (h *APIHandler) ListTimeline(c *gin.Context) {
	items, _ := h.store.ListTimeline(c.Request.Context(), c.Param("familyId"), false)
	sort.Slice(items, func(i, j int) bool {
		if items[i].Date != items[j].Date {
			return items[i].Date > items[j].Date
		}
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})
	OK(c, items)
}
func (h *APIHandler) CreateTimeline(c *gin.Context) {
	var t domain.TimelineItem
	if err := c.ShouldBindJSON(&t); err != nil || strings.TrimSpace(t.Title) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Judul momen wajib diisi")
		return
	}
	t.ID = "tml-" + uuid.NewString()[:8]
	if t.Date == "" {
		t.Date = time.Now().Format("2006-01-02")
	}
	if strings.TrimSpace(t.MilestoneType) == "" {
		t.MilestoneType = "kenangan"
	}
	t.CreatedBy = middleware.CurrentUser(c).UID
	t.CreatedAt = time.Now()
	if err := h.store.SaveTimeline(c.Request.Context(), c.Param("familyId"), &t, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "SAVE_FAILED", err.Error())
		return
	}
	Created(c, t)
}
func (h *APIHandler) UpdateTimeline(c *gin.Context) {
	var req domain.TimelineItem
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Title) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Judul momen wajib diisi")
		return
	}
	items, _ := h.store.ListTimeline(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			items[i].Title = strings.TrimSpace(req.Title)
			items[i].Story = strings.TrimSpace(req.Story)
			if strings.TrimSpace(req.Date) != "" {
				items[i].Date = strings.TrimSpace(req.Date)
			}
			if strings.TrimSpace(req.MilestoneType) != "" {
				items[i].MilestoneType = strings.TrimSpace(req.MilestoneType)
			}
			if err := h.store.SaveTimeline(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "update"); err != nil {
				Fail(c, http.StatusInternalServerError, "UPDATE_FAILED", err.Error())
				return
			}
			OK(c, items[i])
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Momen tidak ditemukan")
}
func (h *APIHandler) DeleteTimeline(c *gin.Context) {
	items, _ := h.store.ListTimeline(c.Request.Context(), c.Param("familyId"), false)
	for i := range items {
		if items[i].ID == c.Param("id") {
			now := time.Now()
			items[i].DeletedAt = &now
			if err := h.store.SaveTimeline(c.Request.Context(), c.Param("familyId"), &items[i], middleware.CurrentActor(c), "delete"); err != nil {
				Fail(c, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
				return
			}
			OK(c, gin.H{"deleted": true})
			return
		}
	}
	Fail(c, http.StatusNotFound, "NOT_FOUND", "Momen tidak ditemukan")
}

func (h *APIHandler) ListApprovals(c *gin.Context) {
	items, _ := h.store.ListApprovals(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateApproval(c *gin.Context) {
	var a domain.Approval
	if err := c.ShouldBindJSON(&a); err != nil || strings.TrimSpace(a.Title) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Judul pengajuan wajib diisi")
		return
	}
	u := middleware.CurrentUser(c)
	a.ID = "apr-" + uuid.NewString()[:8]
	a.RequestedBy = u.UID
	a.RequestedByName = u.DisplayName
	a.Status = "pending"
	a.CreatedAt = time.Now()
	if err := h.store.SaveApproval(c.Request.Context(), c.Param("familyId"), &a, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "SAVE_FAILED", err.Error())
		return
	}
	Created(c, a)
}
func (h *APIHandler) DecideApproval(c *gin.Context) {
	a, err := h.store.GetApproval(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	var req struct {
		Status string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || (req.Status != "approved" && req.Status != "rejected") {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Keputusan harus approved atau rejected")
		return
	}
	u := middleware.CurrentUser(c)
	now := time.Now()
	a.Status = req.Status
	a.DecidedBy = u.UID
	a.DecidedByName = u.DisplayName
	a.DecidedAt = &now
	if err := h.store.SaveApproval(c.Request.Context(), c.Param("familyId"), a, middleware.CurrentActor(c), "update"); err != nil {
		Fail(c, http.StatusInternalServerError, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, a)
}
func (h *APIHandler) DeleteApproval(c *gin.Context) {
	a, err := h.store.GetApproval(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", "Pengajuan tidak ditemukan")
		return
	}
	now := time.Now()
	a.DeletedAt = &now
	if err := h.store.SaveApproval(c.Request.Context(), c.Param("familyId"), a, middleware.CurrentActor(c), "delete"); err != nil {
		Fail(c, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListSplits(c *gin.Context) {
	items, _ := h.store.ListSplits(c.Request.Context(), c.Param("familyId"), false)
	OK(c, items)
}
func (h *APIHandler) CreateSplit(c *gin.Context) {
	var req struct {
		Title       string `json:"title"`
		TotalAmount int64  `json:"totalAmount"`
		HusbandPct  *int64 `json:"husbandPct"`
		Date        string `json:"date"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Title) == "" || req.TotalAmount <= 0 {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Judul dan total biaya wajib diisi")
		return
	}
	husbandPct := int64(50)
	if req.HusbandPct != nil && *req.HusbandPct >= 0 && *req.HusbandPct <= 100 {
		husbandPct = *req.HusbandPct
	}
	husbandShare, wifeShare := service.CalculateSplit(req.TotalAmount, husbandPct)
	u := middleware.CurrentUser(c)
	date := req.Date
	if date == "" {
		date = time.Now().Format("2006-01-02")
	}
	sp := &domain.SplitExpense{
		ID:           "spl-" + uuid.NewString()[:8],
		Title:        strings.TrimSpace(req.Title),
		TotalAmount:  req.TotalAmount,
		PaidByUID:    u.UID,
		PaidByName:   u.DisplayName,
		HusbandShare: husbandShare,
		WifeShare:    wifeShare,
		Settled:      false,
		Date:         date,
		CreatedAt:    time.Now(),
	}
	if err := h.store.SaveSplit(c.Request.Context(), c.Param("familyId"), sp, middleware.CurrentActor(c), "create"); err != nil {
		Fail(c, http.StatusInternalServerError, "SAVE_FAILED", err.Error())
		return
	}
	Created(c, sp)
}
func (h *APIHandler) SettleSplit(c *gin.Context) {
	sp, err := h.store.GetSplit(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	sp.Settled = true
	if err := h.store.SaveSplit(c.Request.Context(), c.Param("familyId"), sp, middleware.CurrentActor(c), "update"); err != nil {
		Fail(c, http.StatusInternalServerError, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, sp)
}
func (h *APIHandler) DeleteSplit(c *gin.Context) {
	sp, err := h.store.GetSplit(c.Request.Context(), c.Param("familyId"), c.Param("id"))
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", "Split biaya tidak ditemukan")
		return
	}
	now := time.Now()
	sp.DeletedAt = &now
	if err := h.store.SaveSplit(c.Request.Context(), c.Param("familyId"), sp, middleware.CurrentActor(c), "delete"); err != nil {
		Fail(c, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

// --- Praktis: AI, Scan, Import/Export, Search, Trash ---

func (h *APIHandler) AIChat(c *gin.Context) {
	var req struct {
		Message string                    `json:"message"`
		History []service.ChatHistoryItem `json:"history"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Message) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Pesan tidak boleh kosong")
		return
	}
	res, err := h.tools.AIChatWithHistory(c.Request.Context(), c.Param("familyId"), req.Message, req.History)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) ScanReceipt(c *gin.Context) {
	in := service.ReceiptInput{}
	if strings.HasPrefix(c.GetHeader("Content-Type"), "multipart/form-data") {
		in.TextHint = c.PostForm("textHint")
		in.OCRText = c.PostForm("ocrText")
		if fileHeader, err := c.FormFile("file"); err == nil {
			in.Filename = fileHeader.Filename
			if f, err := fileHeader.Open(); err == nil {
				defer func() { _ = f.Close() }()
				if data, err := io.ReadAll(io.LimitReader(f, 10<<20)); err == nil {
					in.ImageBytes = data
					ct := fileHeader.Header.Get("Content-Type")
					if ct == "" || ct == "application/octet-stream" {
						ct = http.DetectContentType(data)
					}
					in.MimeType = ct
				}
			}
		}
	} else {
		var req struct {
			Filename string `json:"filename"`
			TextHint string `json:"textHint"`
			OCRText  string `json:"ocrText"`
		}
		_ = c.ShouldBindJSON(&req)
		in.Filename = req.Filename
		in.TextHint = req.TextHint
		in.OCRText = req.OCRText
	}

	draft, err := h.tools.ParseReceipt(c.Request.Context(), c.Param("familyId"), in)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}

	msg := "Draf siap! Periksa dan lengkapi nominal lalu konfirmasi sebelum menyimpan."
	if draft.Amount > 0 {
		switch draft.ExtractionSource {
		case "gemini":
			modelLabel := draft.ExtractionModel
			if modelLabel == "" {
				modelLabel = "Gemini Vision"
			}
			msg = fmt.Sprintf("Bukti berhasil dibaca oleh %s Vision! Periksa draf sebelum menyimpan.", modelLabel)
		case "ocr":
			msg = "Teks bukti berhasil dibaca lewat OCR otomatis! Mohon periksa nominal dan kategori sebelum menyimpan."
		case "hint":
			msg = "Draf disiapkan dari petunjuk teks. Mohon periksa sebelum menyimpan."
		}
	} else {
		msg = "Nominal belum terbaca otomatis. Silakan isi nominal secara manual lalu konfirmasi."
	}

	OK(c, gin.H{
		"draftTransaction":     draft,
		"requiresConfirmation": true,
		"message":              msg,
	})
}

func (h *APIHandler) ExportExcel(c *gin.Context) {
	data, err := h.tools.ExportTransactionsExcel(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	c.Header("Content-Disposition", `attachment; filename="ayfa-keuangan.xlsx"`)
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data)
}

func (h *APIHandler) ExportCSV(c *gin.Context) {
	data, err := h.tools.ExportTransactionsCSV(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	c.Header("Content-Disposition", `attachment; filename="ayfa-keuangan.csv"`)
	c.Data(http.StatusOK, "text/csv; charset=utf-8", data)
}

func (h *APIHandler) ImportTransactions(c *gin.Context) {
	fh, err := c.FormFile("file")
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Pilih file CSV atau Excel (.xlsx) untuk diimpor")
		return
	}
	f, err := fh.Open()
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Gagal membuka file")
		return
	}
	defer func() { _ = f.Close() }()
	raw, err := io.ReadAll(io.LimitReader(f, 5*1024*1024))
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Gagal membaca file")
		return
	}
	imported, skipped, errs := h.tools.ImportTransactions(c.Request.Context(), c.Param("familyId"), fh.Filename, raw, middleware.CurrentActor(c))
	OK(c, gin.H{"imported": imported, "skipped": skipped, "errors": errs})
}

func (h *APIHandler) GoogleSheets(c *gin.Context) {
	payload, err := h.tools.GoogleSheetsPayload(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, payload)
}

func (h *APIHandler) Search(c *gin.Context) {
	results, err := h.tools.GlobalSearch(c.Request.Context(), c.Param("familyId"), c.Query("q"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, results)
}

func (h *APIHandler) Trash(c *gin.Context) {
	items, err := h.store.ListTrash(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) Restore(c *gin.Context) {
	var req struct {
		Collection string `json:"collection"`
		ID         string `json:"id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Collection == "" || req.ID == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Koleksi dan ID wajib diisi")
		return
	}
	if err := h.store.RestoreItem(c.Request.Context(), c.Param("familyId"), req.Collection, req.ID, middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusBadRequest, "RESTORE_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"restored": true})
}

// --- Private Space (Strictly scoped to current authenticated UID) ---

func (h *APIHandler) PrivateStatus(c *gin.Context) {
	st, err := h.private.Status(c.Request.Context(), middleware.CurrentUser(c).UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, st)
}

func (h *APIHandler) PrivateSetupPIN(c *gin.Context) {
	var req struct {
		PIN string `json:"pin"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "PIN wajib diisi")
		return
	}
	tok, err := h.private.SetupPIN(c.Request.Context(), middleware.CurrentUser(c).UID, req.PIN)
		if err != nil {
			status := http.StatusInternalServerError
			if strings.Contains(err.Error(), "sudah diatur") {
				status = http.StatusConflict
			}
			Fail(c, status, "PIN_SETUP_FAILED", err.Error())
			return
		}
	OK(c, gin.H{"sessionToken": tok})
}

func (h *APIHandler) PrivateVerifyPIN(c *gin.Context) {
	var req struct {
		PIN string `json:"pin"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "PIN wajib diisi")
		return
	}
	tok, err := h.private.VerifyPIN(c.Request.Context(), middleware.CurrentUser(c).UID, req.PIN)
	if err != nil {
		Fail(c, http.StatusUnauthorized, "PIN_INVALID", err.Error())
		return
	}
	OK(c, gin.H{"sessionToken": tok})
}

func (h *APIHandler) PrivateChangePIN(c *gin.Context) {
	var req struct {
		CurrentPIN string `json:"currentPin"`
		NewPIN     string `json:"newPin"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "PIN saat ini dan PIN baru wajib diisi")
		return
	}
	tok, err := h.private.ChangePIN(c.Request.Context(), middleware.CurrentUser(c).UID, req.CurrentPIN, req.NewPIN)
	if err != nil {
		status := http.StatusBadRequest
		if strings.Contains(err.Error(), "salah") || strings.Contains(err.Error(), "terkunci") {
			status = http.StatusUnauthorized
		}
		Fail(c, status, "PIN_CHANGE_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"sessionToken": tok})
}

func (h *APIHandler) requirePrivateSession(c *gin.Context) bool {
	tok := c.GetHeader("X-Private-Session")
	if !h.private.ValidateSession(tok, middleware.CurrentUser(c).UID) {
		Fail(c, http.StatusForbidden, "PRIVATE_SESSION_REQUIRED", "Buka kunci ruang pribadi dengan PIN Anda terlebih dahulu")
		return false
	}
	return true
}

func (h *APIHandler) ListPrivateItems(c *gin.Context) {
	if !h.requirePrivateSession(c) {
		return
	}
	items, err := h.private.ListItems(c.Request.Context(), middleware.CurrentUser(c).UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreatePrivateItem(c *gin.Context) {
	if !h.requirePrivateSession(c) {
		return
	}
	var req struct {
		Kind    string `json:"kind"`
		Title   string `json:"title"`
		Content string `json:"content"`
		Amount  int64  `json:"amount"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format catatan pribadi tidak valid")
		return
	}
	item, err := h.private.CreateItem(c.Request.Context(), middleware.CurrentUser(c).UID, req.Kind, req.Title, req.Content, req.Amount)
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, item)
}

func (h *APIHandler) UpdatePrivateItem(c *gin.Context) {
	if !h.requirePrivateSession(c) {
		return
	}
	var req struct {
		Kind    string `json:"kind"`
		Title   string `json:"title"`
		Content string `json:"content"`
		Amount  int64  `json:"amount"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format catatan pribadi tidak valid")
		return
	}
	item, err := h.private.UpdateItem(c.Request.Context(), middleware.CurrentUser(c).UID, c.Param("id"), req.Kind, req.Title, req.Content, req.Amount)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, item)
}

func (h *APIHandler) DeletePrivateItem(c *gin.Context) {
	if !h.requirePrivateSession(c) {
		return
	}
	if err := h.private.DeleteItem(c.Request.Context(), middleware.CurrentUser(c).UID, c.Param("id")); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}
