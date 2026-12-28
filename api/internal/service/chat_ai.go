package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"ayfa-api/internal/domain"
)

var monthYearPattern = regexp.MustCompile(`(?i)\b(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|sep|okt|nov|des)\s+20\d{2}\b`)

func looksLikeFinancialQuestion(msg string) bool {
	lower := strings.ToLower(strings.TrimSpace(msg))
	if strings.Contains(lower, "?") {
		return true
	}
	keywords := []string{
		"pos mana", "saran", "nasihat", "masukan", "kurangi", "hemat", "nabung",
		"laporan", "ringkasan", "bagaimana", "gimana", "kenapa", "mengapa",
		"berdasarkan", "analisis", "evaluasi", "tips", "strategi",
		"uang bebas", "saldo", "berapa", "bandingkan", "rekomendasi",
		"prioritas", "realistis", "solusi", "kesehatan keuangan", "anggaran mana",
	}
	for _, kw := range keywords {
		if strings.Contains(lower, kw) {
			return true
		}
	}
	return false
}

func stripMonthYear(msg string) string {
	return monthYearPattern.ReplaceAllString(msg, "")
}

func (s *ToolsService) buildChatFinancialSnapshot(ctx context.Context, familyID, month string) (map[string]any, *FinancialAdviceResponse, *ReportsData, *DashboardData, []domain.Wallet, error) {
	dash, err := s.finance.ComputeDashboard(ctx, familyID, month)
	if err != nil {
		return nil, nil, nil, nil, nil, err
	}
	rep, err := s.finance.ComputeReports(ctx, familyID, month)
	if err != nil {
		return nil, nil, nil, nil, nil, err
	}
	advice, _ := s.ComputeFinancialAdvice(ctx, familyID, month)
	wallets, _ := s.store.ListWallets(ctx, familyID, false)

	walletNames := make([]string, 0, len(wallets))
	for _, w := range wallets {
		walletNames = append(walletNames, fmt.Sprintf("%s (%s: %s)", w.Name, w.Type, formatAdvisorIDR(w.BalanceIDR)))
	}
	topCats := rep.ByCategory
	if len(topCats) > 8 {
		topCats = topCats[:8]
	}

	snapshot := map[string]any{
		"month":            month,
		"totalBalance":     dash.TotalBalance,
		"liquidBalance":    dash.LiquidBalance,
		"freeCash":         dash.FreeCash,
		"income":           rep.MonthlySummary.TotalIncome,
		"expense":          rep.MonthlySummary.TotalExpense,
		"netCashflow":      rep.MonthlySummary.NetCashflow,
		"unpaidBills":      dash.UnpaidBills,
		"topCategories":    topCats,
		"byBook":           rep.ByBook,
		"goals":            dash.Goals,
		"budgetStatuses":   rep.BudgetStatuses,
		"wallets":          walletNames,
	}
	if advice != nil {
		snapshot["healthScore"] = advice.Metrics.HealthScore
		snapshot["healthGrade"] = advice.Metrics.HealthGrade
		snapshot["savingsRatePct"] = advice.Metrics.SavingsRatePct
		snapshot["emergencyMonths"] = advice.Metrics.EmergencyMonths
		snapshot["obligationRatioPct"] = advice.Metrics.ObligationRatioPct
		snapshot["topCategorySpikes"] = advice.Metrics.TopCategorySpikes
		snapshot["overBudgetCategories"] = advice.Metrics.OverBudgetCategories
		snapshot["smallFrequentSpend"] = advice.Metrics.SmallFrequentSpend
		snapshot["ruleInsights"] = advice.RuleInsights
	}
	return snapshot, advice, rep, dash, wallets, nil
}

func (s *ToolsService) AIChatWithHistory(ctx context.Context, familyID, message string, history []ChatHistoryItem) (*AIChatResponse, error) {
	msg := strings.TrimSpace(message)
	if msg == "" {
		return nil, errors.New("pesan tidak boleh kosong")
	}
	month := time.Now().Format("2006-01")
	snapshot, advice, rep, dash, wallets, err := s.buildChatFinancialSnapshot(ctx, familyID, month)
	if err != nil {
		return nil, err
	}

	// 1. Prioritize Gemini 2.5 Pro for natural intent classification, consultation & drafting
	if s.chatLLM != nil || s.geminiAPIKey != "" {
		var (
			res    *ChatLLMResult
			llmErr error
		)
		if s.chatLLM != nil {
			res, llmErr = s.chatLLM(ctx, msg, history, snapshot)
		} else {
			res, llmErr = s.callGeminiChat(ctx, msg, history, snapshot)
		}
		if llmErr == nil && res != nil {
			if res.Intent == "record_transaction" && res.Transaction != nil && res.Transaction.Amount > 0 && len(wallets) > 0 {
				draft := s.hydrateChatDraft(ctx, familyID, msg, res.Transaction, wallets)
				modelLabel := res.Model
				reply := strings.TrimSpace(res.Reply)
				if reply == "" {
					reply = fmt.Sprintf("Saya menyiapkan draf %s sebesar %s (%s). Periksa dulu lalu tekan Konfirmasi & Simpan ya — saya tidak pernah menyimpan otomatis.", draft.Type, formatAdvisorIDR(draft.Amount), draft.Category)
				}
				return &AIChatResponse{
					Reply:                reply,
					DraftTransaction:     draft,
					RequiresConfirmation: true,
					Model:                modelLabel,
				}, nil
			}
			if strings.TrimSpace(res.Reply) != "" {
				return &AIChatResponse{
					Reply:                strings.TrimSpace(res.Reply),
					RequiresConfirmation: false,
					Model:                res.Model,
				}, nil
			}
		}
	}

	// 2. Smart rule-based answer for consultation/questions (NEVER drafts fake year transactions!)
	if looksLikeFinancialQuestion(msg) {
		return &AIChatResponse{
			Reply:                buildSmartFallbackAnswer(msg, dash, rep, advice),
			RequiresConfirmation: false,
			Model:                "rule-engine",
		}, nil
	}

	// 2b. Preserve voiceLLM transaction drafting integration when configured without chatLLM
	if s.voiceLLM != nil {
		if vr, err := s.ParseVoice(ctx, familyID, VoiceParseInput{
			Transcript: msg,
			Context:    "transaction",
		}); err == nil && vr != nil && vr.ExtractionSource == "gemini" && vr.Transaction != nil && vr.Transaction.Amount > 0 {
			tx := vr.Transaction
			modelNote := ""
			if vr.ExtractionModel != "" {
				modelNote = fmt.Sprintf(" (%s)", vr.ExtractionModel)
			}
			return &AIChatResponse{
				Reply:                fmt.Sprintf("Saya menyiapkan draf %s sebesar %s (%s)%s. Periksa dulu lalu tekan Konfirmasi & Simpan ya — saya tidak pernah menyimpan otomatis.", tx.Type, formatAdvisorIDR(tx.Amount), tx.Category, modelNote),
				DraftTransaction:     tx,
				RequiresConfirmation: true,
				Model:                vr.ExtractionModel,
			}, nil
		}
	}

	// 3. Fallback regex transaction drafting (only when user clearly enters a transaction, not a month/year string)
	cleaned := stripMonthYear(msg)
	amount := parseIndonesianAmount(cleaned)
	if amount > 0 && len(wallets) > 0 {
		draft := s.buildRegexDraft(ctx, familyID, msg, amount, wallets)
		return &AIChatResponse{
			Reply:                fmt.Sprintf("Saya menyiapkan draf %s sebesar %s (%s). Periksa dulu lalu tekan Konfirmasi & Simpan ya — saya tidak pernah menyimpan otomatis.", draft.Type, formatAdvisorIDR(amount), draft.Category),
			DraftTransaction:     draft,
			RequiresConfirmation: true,
			Model:                "rule-engine",
		}, nil
	}

	return &AIChatResponse{
		Reply:                "Coba tanyakan hal seperti: \"pos mana yang paling realistis dikurangi bulan depan?\", \"berapa uang bebas bulan ini?\", atau catat transaksi seperti \"beli kopi 45rb gopay\".",
		RequiresConfirmation: false,
		Model:                "rule-engine",
	}, nil
}

func (s *ToolsService) hydrateChatDraft(ctx context.Context, familyID, rawMsg string, tx *DraftTransaction, wallets []domain.Wallet) *DraftTransaction {
	lower := strings.ToLower(rawMsg)
	txType := strings.ToLower(strings.TrimSpace(tx.Type))
	if txType != "income" && txType != "expense" && txType != "transfer" {
		txType = "expense"
	}
	book := strings.ToLower(strings.TrimSpace(tx.Book))
	if book != "usaha" {
		book = "keluarga"
	}
	srcW := wallets[0]
	if tx.WalletName != "" {
		if found, _ := detectWallets(tx.WalletName, wallets); found != nil {
			srcW = *found
		}
	} else if found, _ := detectWallets(rawMsg, wallets); found != nil {
		srcW = *found
	}
	toWalletID := ""
	toWalletName := ""
	if txType == "transfer" && len(wallets) > 1 {
		if tx.ToWalletName != "" {
			if found, _ := detectWallets(tx.ToWalletName, wallets); found != nil && found.ID != srcW.ID {
				toWalletID = found.ID
				toWalletName = found.Name
			}
		}
		if toWalletID == "" {
			for _, w := range wallets {
				if w.ID != srcW.ID {
					toWalletID = w.ID
					toWalletName = w.Name
					break
				}
			}
		}
	}
	cat := strings.TrimSpace(tx.Category)
	alloc := strings.ToLower(strings.TrimSpace(tx.AllocationGroup))
	if cat == "" {
		if txType == "expense" {
			var rules map[string]string
			if fam, err := s.store.GetFamily(ctx, familyID); err == nil && fam != nil {
				rules = fam.CategoryRules
			}
			cat, alloc = AutoCategorizeExpense(rawMsg, rules)
		} else if txType == "transfer" {
			cat, alloc = "Transfer", "savings"
		} else {
			cat, alloc = "Pemasukan Lainnya", "needs"
		}
	}
	if alloc != "needs" && alloc != "wants" && alloc != "savings" {
		if strings.Contains(lower, "tabung") || txType == "transfer" {
			alloc = "savings"
		} else {
			alloc = "needs"
		}
	}
	note := strings.TrimSpace(tx.Note)
	if note == "" {
		note = rawMsg
	}
	date := strings.TrimSpace(tx.Date)
	if _, err := time.Parse("2006-01-02", date); err != nil {
		date = parseRelativeDate(rawMsg, time.Now())
	}
	txTime := normalizeTxHHMM(tx.Time)
	if txTime == "" {
		txTime = extractSpokenOrReceiptTime(rawMsg)
	}
	return &DraftTransaction{
		Type:                 txType,
		Book:                 book,
		WalletID:             srcW.ID,
		WalletName:           srcW.Name,
		ToWalletID:           toWalletID,
		ToWalletName:         toWalletName,
		Category:             cat,
		AllocationGroup:      alloc,
		Amount:               tx.Amount,
		Note:                 note,
		Date:                 date,
		Time:                 txTime,
		RequiresConfirmation: true,
	}
}

func (s *ToolsService) buildRegexDraft(ctx context.Context, familyID, msg string, amount int64, wallets []domain.Wallet) *DraftTransaction {
	lower := strings.ToLower(msg)
	txType := "expense"
	category := "Belanja Bulanan"
	alloc := "needs"
	if strings.Contains(lower, "transfer") || strings.Contains(lower, "pindah") || strings.Contains(lower, "sisih") || strings.Contains(lower, "top up") || strings.Contains(lower, "topup") {
		txType = "transfer"
		category = "Transfer"
		alloc = "savings"
	} else if strings.Contains(lower, "gaji") || strings.Contains(lower, "bonus") || strings.Contains(lower, "pemasukan") || strings.Contains(lower, "uang masuk") || strings.Contains(lower, "dana masuk") || strings.Contains(lower, "jual") || strings.Contains(lower, "omzet") || strings.Contains(lower, "terima") {
		txType = "income"
		if strings.Contains(lower, "gaji") {
			category = "Gaji"
		} else if strings.Contains(lower, "bonus") {
			category = "Bonus"
		} else if strings.Contains(lower, "jual") || strings.Contains(lower, "omzet") {
			category = "Penjualan"
		} else if strings.Contains(lower, "dividen") || strings.Contains(lower, "bunga") || strings.Contains(lower, "investasi") {
			category = "Hasil Investasi"
		} else {
			category = "Pemasukan Lainnya"
		}
	} else {
		var rules map[string]string
		if fam, err := s.store.GetFamily(ctx, familyID); err == nil && fam != nil {
			rules = fam.CategoryRules
		}
		category, alloc = AutoCategorizeExpense(msg, rules)
	}

	srcW, dstW := detectWallets(msg, wallets)
	chosen := wallets[0]
	if srcW != nil {
		chosen = *srcW
	}
	toWallet, toWalletName := "", ""
	if txType == "transfer" && len(wallets) > 1 {
		if dstW != nil && dstW.ID != chosen.ID {
			toWallet, toWalletName = dstW.ID, dstW.Name
		} else {
			for _, w := range wallets {
				if w.ID != chosen.ID {
					toWallet, toWalletName = w.ID, w.Name
					break
				}
			}
		}
	}
	book := "keluarga"
	if strings.Contains(lower, "usaha") || strings.Contains(lower, "bahan") || strings.Contains(lower, "kue") || strings.Contains(lower, "jualan") || strings.Contains(lower, "omzet") {
		book = "usaha"
	}
	return &DraftTransaction{
		Type:                 txType,
		Book:                 book,
		WalletID:             chosen.ID,
		WalletName:           chosen.Name,
		ToWalletID:           toWallet,
		ToWalletName:         toWalletName,
		Category:             category,
		AllocationGroup:      alloc,
		Amount:               amount,
		Note:                 msg,
		Date:                 parseRelativeDate(msg, time.Now()),
		Time:                 extractSpokenOrReceiptTime(msg),
		RequiresConfirmation: true,
	}
}

func buildSmartFallbackAnswer(_ string, dash *DashboardData, rep *ReportsData, advice *FinancialAdviceResponse) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Ringkasan bulan %s:\n", dash.Month)
	fmt.Fprintf(&b, "• Pemasukan: %s | Pengeluaran: %s\n", formatAdvisorIDR(rep.MonthlySummary.TotalIncome), formatAdvisorIDR(rep.MonthlySummary.TotalExpense))
	fmt.Fprintf(&b, "• Uang bebas: %s | Total saldo: %s\n", formatAdvisorIDR(dash.FreeCash), formatAdvisorIDR(dash.TotalBalance))

	if len(rep.ByCategory) > 0 {
		b.WriteString("\nPos pengeluaran terbesar yang paling realistis ditinjau:")
		limit := len(rep.ByCategory)
		if limit > 3 {
			limit = 3
		}
		for i := 0; i < limit; i++ {
			c := rep.ByCategory[i]
			fmt.Fprintf(&b, "\n%d. %s — %s", i+1, c.Category, formatAdvisorIDR(c.Total))
		}
	}
	if advice != nil && len(advice.Metrics.OverBudgetCategories) > 0 {
		fmt.Fprintf(&b, "\n\nPrioritas pengurangan: %s (melewati anggaran).", strings.Join(advice.Metrics.OverBudgetCategories, ", "))
	}
	if advice != nil && len(advice.RuleInsights) > 0 && advice.RuleInsights[0].ActionHint != "" {
		fmt.Fprintf(&b, "\nSaran cepat: %s", advice.RuleInsights[0].ActionHint)
	}
	return b.String()
}

func (s *ToolsService) callGeminiChat(ctx context.Context, message string, history []ChatHistoryItem, snapshot map[string]any) (*ChatLLMResult, error) {
	rawSnap, err := json.Marshal(snapshot)
	if err != nil {
		return nil, err
	}
	var histText strings.Builder
	if len(history) > 0 {
		start := 0
		if len(history) > 6 {
			start = len(history) - 6
		}
		for _, h := range history[start:] {
			role := "User"
			if h.Role == "assistant" {
				role = "Asisten"
			}
			t := strings.TrimSpace(h.Text)
			if t != "" {
				fmt.Fprintf(&histText, "%s: %s\n", role, t)
			}
		}
	}

	systemPrompt := fmt.Sprintf(`Kamu adalah asisten & penasihat keuangan keluarga Indonesia di aplikasi AyFa yang cerdas, hangat, objektif, dan sangat praktis untuk pasangan suami-istri.

Snapshot keuangan keluarga saat ini (JSON faktual dari server, transfer antar-wallet sudah dikecualikan):
%s

TUGAS UTAMA — Tentukan "intent":
1. intent = "question": jika user BERTANYA, BERDISKUSI, meminta SARAN/ANALISIS/EVALUASI, membandingkan laporan, atau membahas angka/tahun (contoh: "Berdasarkan laporan Desember 2026..., pos mana yang paling realistis kami kurangi?", "gimana cara hemat?", "berapa uang bebas?").
   - WAJIB jawab langsung dengan merujuk kategori & nominal Rupiah asli dari snapshot di atas.
   - Berikan langkah konkret & angka target yang realistis.
   - JANGAN mengarang angka atau membuat draf transaksi! Kosongkan field "transaction".
2. intent = "record_transaction": HANYA jika user secara eksplisit ingin MENCATAT transaksi baru (contoh: "beli kopi 45rb gopay", "makan malam 20rb jam 08.30 malam", "gaji 10jt masuk bca", "transfer 500rb bca ke dana").
   - Isi field "transaction" lengkap dengan angka integer Rupiah (tanpa titik/koma) dan "time" dalam format 24 jam "HH:MM" jika user menyebut jam (konversi pagi/siang/sore/malam, mis. "jam 08.30 malam" => "20:30", "jam setengah 9 malam" => "20:30"); kosongkan "" bila tidak disebut.

Riwayat percakapan singkat:
%s
Pesan terbaru user:
%s`, string(rawSnap), histText.String(), message)

	schema := map[string]any{
		"type": "OBJECT",
		"properties": map[string]any{
			"intent": map[string]any{"type": "STRING", "enum": []string{"question", "record_transaction"}},
			"reply":  map[string]any{"type": "STRING"},
			"transaction": map[string]any{
				"type": "OBJECT",
				"properties": map[string]any{
					"type":            map[string]any{"type": "STRING", "enum": []string{"income", "expense", "transfer"}},
					"book":            map[string]any{"type": "STRING", "enum": []string{"keluarga", "usaha"}},
					"amount":          map[string]any{"type": "INTEGER"},
					"category":        map[string]any{"type": "STRING"},
					"allocationGroup": map[string]any{"type": "STRING", "enum": []string{"needs", "wants", "savings"}},
					"walletName":      map[string]any{"type": "STRING"},
					"toWalletName":    map[string]any{"type": "STRING"},
					"note":            map[string]any{"type": "STRING"},
					"date":            map[string]any{"type": "STRING"},
					"time":            map[string]any{"type": "STRING"},
				},
			},
		},
		"required": []string{"intent", "reply"},
	}

	reqBody := map[string]any{
		"contents": []map[string]any{
			{"role": "user", "parts": []map[string]any{{"text": systemPrompt}}},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"responseSchema":   schema,
			"temperature":      0.25,
		},
	}
	rawReq, err := json.Marshal(reqBody)
	if err != nil {
		return nil, err
	}

	var (
		body      []byte
		usedModel string
		lastErr   error
	)
	for _, model := range s.geminiProModelsToTry() {
		gCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		endpoint := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent", model)
		httpReq, reqErr := http.NewRequestWithContext(gCtx, http.MethodPost, endpoint, bytes.NewReader(rawReq))
		if reqErr != nil {
			cancel()
			return nil, reqErr
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("x-goog-api-key", s.geminiAPIKey)

		httpResp, doErr := http.DefaultClient.Do(httpReq)
		if doErr != nil {
			cancel()
			lastErr = doErr
			continue
		}
		respBody, readErr := io.ReadAll(io.LimitReader(httpResp.Body, 2<<20))
		_ = httpResp.Body.Close()
		cancel()
		if readErr != nil {
			lastErr = readErr
			continue
		}
		if httpResp.StatusCode == http.StatusNotFound || httpResp.StatusCode == http.StatusTooManyRequests || httpResp.StatusCode >= 500 {
			lastErr = fmt.Errorf("gemini %s status %d", model, httpResp.StatusCode)
			continue
		}
		if httpResp.StatusCode < 200 || httpResp.StatusCode >= 300 {
			return nil, fmt.Errorf("gemini %s status %d", model, httpResp.StatusCode)
		}
		body = respBody
		usedModel = model
		break
	}
	if len(body) == 0 {
		if lastErr != nil {
			return nil, lastErr
		}
		return nil, errors.New("gemini chat tidak mengembalikan respons")
	}

	var gResp struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(body, &gResp); err != nil {
		return nil, err
	}
	if len(gResp.Candidates) == 0 || len(gResp.Candidates[0].Content.Parts) == 0 {
		return nil, errors.New("hasil gemini chat kosong")
	}

	jsonText := strings.TrimSpace(gResp.Candidates[0].Content.Parts[0].Text)
	jsonText = strings.TrimPrefix(jsonText, "```json")
	jsonText = strings.TrimPrefix(jsonText, "```")
	jsonText = strings.TrimSuffix(jsonText, "```")
	jsonText = strings.TrimSpace(jsonText)

	var parsed struct {
		Intent      string            `json:"intent"`
		Reply       string            `json:"reply"`
		Transaction *DraftTransaction `json:"transaction,omitempty"`
	}
	if err := json.Unmarshal([]byte(jsonText), &parsed); err != nil {
		return nil, err
	}
	return &ChatLLMResult{
		Intent:      parsed.Intent,
		Reply:       parsed.Reply,
		Transaction: parsed.Transaction,
		Model:       usedModel,
	}, nil
}
