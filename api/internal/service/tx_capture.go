package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/domain"
)

type TxCaptureInput struct {
	UID       string `json:"uid"`
	FamilyID  string `json:"familyId"`
	Token     string `json:"token"`
	SourceApp string `json:"sourceApp"`
	Title     string `json:"title"`
	Text      string `json:"text"`
}

type TxCaptureResult struct {
	Ignored      bool                      `json:"ignored"`
	Reason       string                    `json:"reason,omitempty"`
	Deduplicated bool                      `json:"deduplicated"`
	Notification *domain.InAppNotification `json:"notification,omitempty"`
}

type TxConfirmInput struct {
	Type             string `json:"type"` // expense | income | transfer
	Amount           int64  `json:"amount"`
	Category         string `json:"category"`
	OriginalCategory string `json:"originalCategory"`
	LearnKeyword     string `json:"learnKeyword"`
	WalletID         string `json:"walletId"`
	ToWalletID       string `json:"toWalletId"`
	Date             string `json:"date"`
	Note             string `json:"note"`
	Book             string `json:"book"`
	AllocationGroup  string `json:"allocationGroup"`
}

type TxConfirmResult struct {
	Transaction  *domain.Transaction       `json:"transaction"`
	Notification *domain.InAppNotification `json:"notification"`
	LearnedRule  string                    `json:"learnedRule,omitempty"`
}

var otpKeywords = []string{
	"otp",
	"kode verifikasi",
	"verification code",
	"kode rahasia",
	"jangan berikan",
	"do not share",
	"passcode",
	"one-time password",
	"one time password",
	"token aktivasi",
}

func isOTPOrSensitiveMessage(title, text string) bool {
	lc := strings.ToLower(title + " " + text)
	for _, kw := range otpKeywords {
		if strings.Contains(lc, kw) {
			return true
		}
	}
	return false
}

func formatIDRShort(amt int64) string {
	s := strconv.FormatInt(amt, 10)
	var b strings.Builder
	n := len(s)
	for i, ch := range s {
		if i > 0 && (n-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(ch)
	}
	return "Rp " + b.String()
}

func detectSourceLabel(sourceApp, combined string) string {
	if s := strings.TrimSpace(sourceApp); s != "" {
		return s
	}
	lc := strings.ToLower(combined)
	switch {
	case strings.Contains(lc, "gopay") || strings.Contains(lc, "gojek"):
		return "GoPay"
	case strings.Contains(lc, "bca"):
		return "BCA"
	case strings.Contains(lc, "mandiri") || strings.Contains(lc, "livin"):
		return "Mandiri"
	case strings.Contains(lc, "bni"):
		return "BNI"
	case strings.Contains(lc, "bri") || strings.Contains(lc, "brimo"):
		return "BRI"
	case strings.Contains(lc, "bsi"):
		return "BSI"
	case strings.Contains(lc, "dana"):
		return "DANA"
	case strings.Contains(lc, "ovo"):
		return "OVO"
	case strings.Contains(lc, "shopeepay"):
		return "ShopeePay"
	case strings.Contains(lc, "qris"):
		return "QRIS"
	default:
		return "Transaksi"
	}
}

func matchWalletByHint(wallets []domain.Wallet, text string) *domain.Wallet {
	lc := strings.ToLower(text)
	for i := range wallets {
		wn := strings.ToLower(strings.TrimSpace(wallets[i].Name))
		if wn != "" && strings.Contains(lc, wn) {
			return &wallets[i]
		}
	}
	if len(wallets) > 0 {
		return &wallets[0]
	}
	return nil
}

// IngestCapturedNotification parses a bank/e-wallet notification (from MacroDroid, Gmail Apps Script,
// iOS Shortcuts, or in-app test), filters out OTPs, creates a tx_confirm notification in inbox, and
// sends a lock-screen-safe push notification without ever auto-saving the transaction.
func (s *ToolsService) IngestCapturedNotification(ctx context.Context, notifSvc *NotificationService, in TxCaptureInput) (*TxCaptureResult, error) {
	uid := strings.TrimSpace(in.UID)
	familyID := strings.TrimSpace(in.FamilyID)
	if uid == "" || familyID == "" {
		return nil, errors.New("uid dan familyId wajib diisi")
	}
	ok, err := s.store.IsFamilyMember(ctx, familyID, uid)
	if err != nil || !ok {
		return nil, errors.New("akses ruang keluarga tidak valid")
	}

	rawTitle := strings.TrimSpace(in.Title)
	rawText := strings.TrimSpace(in.Text)
	if rawTitle == "" && rawText == "" {
		return &TxCaptureResult{Ignored: true, Reason: "empty"}, nil
	}

	// Strictly filter out OTP / security messages
	if isOTPOrSensitiveMessage(rawTitle, rawText) {
		return &TxCaptureResult{Ignored: true, Reason: "otp_ignored"}, nil
	}

	combined := strings.TrimSpace(strings.Join([]string{in.SourceApp, rawTitle, rawText}, " "))
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	wallets, _ := s.store.ListWallets(ctx, familyID, false)
	now := time.Now()

	// Parse amount & metadata using deterministic Indonesian parser + comma-thousands support
	amt, hasAmt := parseAnyLineAmount(combined)
	if !hasAmt || amt <= 0 {
		return &TxCaptureResult{Ignored: true, Reason: "no_amount"}, nil
	}

	lc := strings.ToLower(combined)
	txType := "expense"
	switch {
	case strings.Contains(lc, "dana masuk") || strings.Contains(lc, "uang masuk") || strings.Contains(lc, "transfer masuk") ||
		strings.Contains(lc, "kredit") || strings.Contains(lc, "menerima") || strings.Contains(lc, "diterima") ||
		strings.Contains(lc, "refund") || strings.Contains(lc, "cashback") || strings.Contains(lc, "gaji"):
		txType = "income"
	case strings.Contains(lc, "pindah buku") || strings.Contains(lc, "top up") || strings.Contains(lc, "topup"):
		txType = "transfer"
	}

	dateStr := parseExplicitDateFromLine(combined, now)
	if dateStr == "" {
		dateStr = now.In(jakartaLoc("Asia/Jakarta")).Format("2006-01-02")
	}

	sourceLabel := detectSourceLabel(in.SourceApp, combined)
	chosenWallet := matchWalletByHint(wallets, combined)
	walletID, walletName := "", ""
	if chosenWallet != nil {
		walletID = chosenWallet.ID
		walletName = chosenWallet.Name
	}

	desc := strings.TrimSpace(rawText)
	if desc == "" {
		desc = rawTitle
	}
	// Clean merchant hint from "ke <Merchant>" pattern if present
	if m := beneficiaryRegex.FindStringSubmatch(rawText); len(m) >= 2 && strings.TrimSpace(m[1]) != "" {
		cleanMerch := strings.TrimRight(strings.TrimSpace(m[1]), ".!,")
		if len(cleanMerch) > 60 {
			cleanMerch = cleanMerch[:60]
		}
		desc = cleanMerch
	} else {
		cleaned := cleanDescFromLine(desc)
		if cleaned != "" {
			if len(cleaned) > 80 {
				cleaned = cleaned[:80]
			}
			desc = cleaned
		}
	}

	category := defaultCategoryForText(txType, desc+" "+rawText)
	if _, ruleCat := matchCategoryRule(fam.CategoryRules, desc+" "+combined); ruleCat != "" {
		category = ruleCat
	}

	// Minute-scoped dedupe to prevent duplicate alerts from retried webhooks
	minBucket := now.In(jakartaLoc("Asia/Jakarta")).Format("2006-01-02-15-04")
	sum := sha256.Sum256([]byte(strings.ToLower(familyID + "|" + sourceLabel + "|" + rawTitle + "|" + rawText + "|" + minBucket)))
	dedupeKey := "txcap:" + hex.EncodeToString(sum[:])[:16]

	existing, _ := s.store.ListNotifications(ctx, uid, 50)
	for _, ex := range existing {
		if ex.DedupeKey == dedupeKey {
			cp := ex
			return &TxCaptureResult{Deduplicated: true, Notification: &cp}, nil
		}
	}

	kindLabel := "Keluar"
	if txType == "income" {
		kindLabel = "Masuk"
	} else if txType == "transfer" {
		kindLabel = "Transfer"
	}

	alloc := "needs"
	if txType == "transfer" {
		alloc = "savings"
	}

	rawSnippet := strings.TrimSpace(strings.Join([]string{rawTitle, rawText}, " — "))
	if len(rawSnippet) > 220 {
		rawSnippet = rawSnippet[:220] + "..."
	}

	n := &domain.InAppNotification{
		ID:            "ntf-" + uuid.NewString()[:8],
		UID:           uid,
		FamilyID:      familyID,
		Category:      "tx_capture",
		Title:         fmt.Sprintf("Transaksi %s %s • %s", sourceLabel, kindLabel, formatIDRShort(amt)),
		Body:          fmt.Sprintf("Apakah ingin memasukkan transaksi ini ke rekap transaksi AyFa? (%s)", desc),
		SafeLockTitle: "AyFa • Transaksi Terdeteksi",
		SafeLockBody:  "Apakah ingin memasukkan transaksi ini ke rekap transaksi AyFa? Ketuk untuk konfirmasi.",
		ActionType:    "tx_confirm",
		ActionPayload: map[string]string{
			"txType":           txType,
			"amount":           strconv.FormatInt(amt, 10),
			"description":      desc,
			"category":         category,
			"originalCategory": category,
			"walletId":         walletID,
			"walletName":       walletName,
			"date":             dateStr,
			"sourceApp":        sourceLabel,
			"rawText":          rawSnippet,
			"note":             desc,
			"book":             "keluarga",
			"allocationGroup":  alloc,
		},
		Status:     "unread",
		DedupeKey:  dedupeKey,
		EventCount: 1,
		CreatedAt:  now,
		UpdatedAt:  now,
	}

	if err := s.store.SaveNotification(ctx, uid, n); err != nil {
		return nil, err
	}
	if notifSvc != nil {
		notifSvc.SendTxCapturePush(ctx, uid, n, now)
	}
	return &TxCaptureResult{Notification: n}, nil
}

// ConfirmCapturedNotification saves a tx_confirm notification into the family's ledger after explicit user confirmation.
func (s *ToolsService) ConfirmCapturedNotification(ctx context.Context, uid, notifID string, in TxConfirmInput, actor *domain.Member) (*TxConfirmResult, error) {
	n, err := s.store.GetNotification(ctx, uid, notifID)
	if err != nil {
		return nil, err
	}
	if n.ActionType != "tx_confirm" {
		return nil, errors.New("notifikasi ini bukan draf konfirmasi transaksi")
	}
	if n.Status == "done" {
		return nil, errors.New("transaksi ini sudah disimpan sebelumnya")
	}
	if n.Status == "cancelled" {
		return nil, errors.New("notifikasi transaksi ini sudah diabaikan")
	}
	if n.FamilyID == "" {
		return nil, errors.New("familyId tidak ditemukan pada notifikasi")
	}

	txType := strings.ToLower(strings.TrimSpace(in.Type))
	if txType != "expense" && txType != "income" && txType != "transfer" {
		txType = firstNonEmpty(n.ActionPayload["txType"], "expense")
	}
	amt := in.Amount
	if amt <= 0 {
		amt, _ = strconv.ParseInt(n.ActionPayload["amount"], 10, 64)
	}
	if amt <= 0 {
		return nil, errors.New("nominal transaksi harus lebih dari 0")
	}

	walletID := firstNonEmpty(in.WalletID, n.ActionPayload["walletId"])
	if walletID == "" {
		if wallets, _ := s.store.ListWallets(ctx, n.FamilyID, false); len(wallets) > 0 {
			walletID = wallets[0].ID
		}
	}
	if walletID == "" {
		return nil, errors.New("pilih wallet terlebih dahulu")
	}
	if txType == "transfer" && (in.ToWalletID == "" || in.ToWalletID == walletID) {
		return nil, errors.New("pilih wallet tujuan transfer yang berbeda")
	}

	origCat := firstNonEmpty(in.OriginalCategory, n.ActionPayload["originalCategory"])
	cat := firstNonEmpty(in.Category, firstNonEmpty(origCat, defaultCategoryForText(txType, in.Note)))
	dateStr := firstNonEmpty(in.Date, firstNonEmpty(n.ActionPayload["date"], time.Now().Format("2006-01-02")))
	note := firstNonEmpty(in.Note, n.ActionPayload["description"])
	book := in.Book
	if book != "keluarga" && book != "usaha" {
		book = "keluarga"
	}
	alloc := in.AllocationGroup
	if alloc != "needs" && alloc != "wants" && alloc != "savings" {
		if txType == "transfer" {
			alloc = "savings"
		} else {
			alloc = "needs"
		}
	}

	tx, _, err := s.finance.CreateTransaction(ctx, n.FamilyID, &domain.Transaction{
		Type:            txType,
		Book:            book,
		WalletID:        walletID,
		ToWalletID:      in.ToWalletID,
		Category:        cat,
		AllocationGroup: alloc,
		Amount:          amt,
		Note:            note,
		Date:            dateStr,
		ClientTxID:      "txcap-" + n.ID,
	}, actor)
	if err != nil {
		return nil, err
	}

	learnedRule := ""
	if cat != "" && origCat != "" && !strings.EqualFold(cat, origCat) {
		if fam, ferr := s.store.GetFamily(ctx, n.FamilyID); ferr == nil {
			kw := normalizeKeyword(firstNonEmpty(in.LearnKeyword, extractLearnKeyword(note)))
			if len(kw) >= 2 && len(fam.CategoryRules) < 200 {
				if fam.CategoryRules == nil {
					fam.CategoryRules = make(map[string]string)
				}
				fam.CategoryRules[kw] = cat
				_ = s.store.UpdateFamily(ctx, fam)
				learnedRule = kw
			}
		}
	}

	now := time.Now()
	n.Status = "done"
	n.ReadAt = &now
	n.ActedAt = &now
	n.UpdatedAt = now
	_ = s.store.SaveNotification(ctx, uid, n)

	return &TxConfirmResult{
		Transaction:  tx,
		Notification: n,
		LearnedRule:  learnedRule,
	}, nil
}
