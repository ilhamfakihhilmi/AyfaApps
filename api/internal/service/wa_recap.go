package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/domain"
)

// WARecapRawItem matches the exact structured JSON schema returned by Gemini.
type WARecapRawItem struct {
	Date        string `json:"date"`
	Description string `json:"description"`
	Amount      int64  `json:"amount"`
	Type        string `json:"type"` // income | expense | transfer | receivable | subtotal | unclear
	Category    string `json:"category"`
	Section     string `json:"section"`
	SourceLine  string `json:"sourceLine"`
	Note        string `json:"note"`
}

type WARecapReviewItem struct {
	Index                 int      `json:"index"`
	Selected              bool     `json:"selected"`
	Date                  string   `json:"date"`
	Description           string   `json:"description"`
	Amount                int64    `json:"amount"`
	Type                  string   `json:"type"`
	Category              string   `json:"category"`
	OriginalCategory      string   `json:"originalCategory"`
	CategoryRuleApplied   string   `json:"categoryRuleApplied,omitempty"`
	SuggestedLearnKeyword string   `json:"suggestedLearnKeyword,omitempty"`
	Section               string   `json:"section"`
	SourceLine            string   `json:"sourceLine"`
	Note                  string   `json:"note"`
	PossibleDuplicate     bool     `json:"possibleDuplicate"`
	DuplicateReason       string   `json:"duplicateReason,omitempty"`
	ValidationNotes       []string `json:"validationNotes,omitempty"`
}

type WARecapSubtotalCheck struct {
	Section          string `json:"section"`
	Label            string `json:"label"`
	SourceLine       string `json:"sourceLine"`
	ExpectedAmount   int64  `json:"expectedAmount"`
	CalculatedAmount int64  `json:"calculatedAmount"`
	Difference       int64  `json:"difference"`
	Matched          bool   `json:"matched"`
	Status           string `json:"status"` // matched | mismatch
}

type WARecapSummary struct {
	TotalIncome     int64 `json:"totalIncome"`
	TotalExpense    int64 `json:"totalExpense"`
	TotalTransfer   int64 `json:"totalTransfer"`
	TotalReceivable int64 `json:"totalReceivable"`
	UnclearCount    int   `json:"unclearCount"`
	DuplicateCount  int   `json:"duplicateCount"`
	SubtotalCount   int   `json:"subtotalCount"`
	ItemCount       int   `json:"itemCount"`
}

type WARecapParseResponse struct {
	ParserSource          string                 `json:"parserSource"` // gemini | fallback
	Model                 string                 `json:"model"`
	RecapHash             string                 `json:"recapHash"`
	RekapDuplicate        bool                   `json:"rekapDuplicate"`
	RekapDuplicateMessage string                 `json:"rekapDuplicateMessage,omitempty"`
	Items                 []WARecapReviewItem    `json:"items"`
	SubtotalChecks        []WARecapSubtotalCheck `json:"subtotalChecks"`
	Warnings              []string               `json:"warnings"`
	Summary               WARecapSummary         `json:"summary"`
	CategoryRules         map[string]string      `json:"categoryRules"`
	RequiresConfirmation  bool                   `json:"requiresConfirmation"`
}

type WARecapConfirmItem struct {
	Index            int    `json:"index"`
	Date             string `json:"date"`
	Description      string `json:"description"`
	Amount           int64  `json:"amount"`
	Type             string `json:"type"` // income | expense | transfer | receivable
	Category         string `json:"category"`
	OriginalCategory string `json:"originalCategory"`
	LearnKeyword     string `json:"learnKeyword"`
	Section          string `json:"section"`
	Note             string `json:"note"`
	WalletID         string `json:"walletId"`
	ToWalletID       string `json:"toWalletId"`
	Book             string `json:"book"`
	AllocationGroup  string `json:"allocationGroup"`
}

type WARecapConfirmInput struct {
	RecapHash       string               `json:"recapHash"`
	DefaultWalletID string               `json:"defaultWalletId"`
	DefaultDate     string               `json:"defaultDate"`
	Items           []WARecapConfirmItem `json:"items"`
}

type WARecapConfirmResult struct {
	SavedTransactions int               `json:"savedTransactions"`
	SavedReceivables  int               `json:"savedReceivables"`
	Deduplicated      int               `json:"deduplicated"`
	LearnedRules      map[string]string `json:"learnedRules"`
	TotalAmount       int64             `json:"totalAmount"`
}

var (
	validWARecapTypes = map[string]bool{
		"income":     true,
		"expense":    true,
		"transfer":   true,
		"receivable": true,
		"subtotal":   true,
		"unclear":    true,
	}
	commaThousandsRegex = regexp.MustCompile(`\b(\d{1,3}(?:,\d{3})+)\b`)
	dotThousandsRegex   = regexp.MustCompile(`\b(\d{1,3}(?:\.\d{3})+)\b`)
	shortMoneyRegex     = regexp.MustCompile(`(?i)\b(\d+(?:[.,]\d+)?)\s*(jt|juta|rb|ribu|k)\b`)
	plainIntAmountRegex = regexp.MustCompile(`\b(\d{4,})\b`)
	waDateISORegex      = regexp.MustCompile(`\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b`)
	waDateSlashRegex    = regexp.MustCompile(`\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b`)
	waDateShortIDRegex  = regexp.MustCompile(`(?i)\b(0?[1-9]|[12]\d|3[01])\s+(jan|januari|feb|februari|mar|maret|apr|april|mei|jun|juni|jul|juli|agu|agustus|sep|sept|september|okt|oktober|nov|november|des|desember)(?:\s+(20\d{2}))?\b`)
)

func computeRecapHash(raw string) string {
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	norm := make([]string, 0, len(lines))
	for _, ln := range lines {
		clean := strings.Join(strings.Fields(strings.ToLower(ln)), " ")
		if clean != "" {
			norm = append(norm, clean)
		}
	}
	sum := sha256.Sum256([]byte(strings.Join(norm, "\n")))
	return hex.EncodeToString(sum[:])
}

func normalizeKeyword(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	re := regexp.MustCompile(`[^\p{L}\p{N}\s]+`)
	s = re.ReplaceAllString(s, " ")
	s = strings.Join(strings.Fields(s), " ")
	return s
}

var descStopPrefixes = map[string]bool{
	"beli": true, "bayar": true, "uang": true, "biaya": true,
	"belanja": true, "ongkos": true, "pembayaran": true, "untuk": true,
	"tf": true, "transfer": true, "kirim": true, "terima": true, "dapat": true,
}

func extractLearnKeyword(description string) string {
	norm := normalizeKeyword(description)
	if norm == "" {
		return ""
	}
	tokens := strings.Fields(norm)
	out := make([]string, 0, 2)
	for _, tok := range tokens {
		if len(out) == 0 && descStopPrefixes[tok] {
			continue
		}
		if len(tok) <= 1 {
			continue
		}
		// stop at pure numbers or unit tokens once we already have a meaningful keyword
		allDigits := true
		for _, r := range tok {
			if r < '0' || r > '9' {
				allDigits = false
				break
			}
		}
		if allDigits {
			if len(out) > 0 {
				break
			}
			continue
		}
		out = append(out, tok)
		if len(out) >= 1 && len(tok) >= 4 {
			break
		}
		if len(out) >= 2 {
			break
		}
	}
	return strings.Join(out, " ")
}

func matchCategoryRule(rules map[string]string, text string) (keyword, category string) {
	if len(rules) == 0 {
		return "", ""
	}
	hay := " " + normalizeKeyword(text) + " "
	bestLen := 0
	for k, cat := range rules {
		nk := normalizeKeyword(k)
		if len(nk) < 2 || strings.TrimSpace(cat) == "" {
			continue
		}
		if strings.Contains(hay, " "+nk+" ") || strings.Contains(hay, nk) {
			if len(nk) > bestLen {
				bestLen = len(nk)
				keyword = nk
				category = strings.TrimSpace(cat)
			}
		}
	}
	return keyword, category
}

func parseCommaThousandsFromLine(line string) (int64, bool) {
	m := commaThousandsRegex.FindStringSubmatch(line)
	if len(m) < 2 {
		return 0, false
	}
	clean := strings.ReplaceAll(m[1], ",", "")
	val, err := strconv.ParseInt(clean, 10, 64)
	if err != nil || val <= 0 {
		return 0, false
	}
	return val, true
}

func parseExplicitDateFromLine(line string, now time.Time) string {
	if m := waDateISORegex.FindString(line); m != "" {
		return m
	}
	if m := waDateSlashRegex.FindStringSubmatch(line); len(m) == 4 {
		day, _ := strconv.Atoi(m[1])
		mon, _ := strconv.Atoi(m[2])
		year, _ := strconv.Atoi(m[3])
		return fmt.Sprintf("%04d-%02d-%02d", year, mon, day)
	}
	if m := waDateShortIDRegex.FindStringSubmatch(line); len(m) >= 3 {
		day, _ := strconv.Atoi(m[1])
		mon := indonesianMonthNumber(strings.ToLower(m[2]))
		if mon > 0 {
			year := now.Year()
			if len(m) >= 4 && m[3] != "" {
				year, _ = strconv.Atoi(m[3])
			} else if time.Month(mon) > now.Month()+1 {
				// Avoid fabricating future year silently if clearly from previous year
				year = now.Year() - 1
			}
			return fmt.Sprintf("%04d-%02d-%02d", year, mon, day)
		}
	}
	return ""
}

func indonesianMonthNumber(m string) int {
	switch m {
	case "jan", "januari":
		return 1
	case "feb", "februari":
		return 2
	case "mar", "maret":
		return 3
	case "apr", "april":
		return 4
	case "mei":
		return 5
	case "jun", "juni":
		return 6
	case "jul", "juli":
		return 7
	case "agu", "agustus":
		return 8
	case "sep", "sept", "september":
		return 9
	case "okt", "oktober":
		return 10
	case "nov", "november":
		return 11
	case "des", "desember":
		return 12
	default:
		return 0
	}
}

func parseAnyLineAmount(line string) (int64, bool) {
	if m := currencyAmountRegex.FindStringSubmatch(line); len(m) >= 2 {
		numStr := strings.TrimRight(m[1], ".,")
		// Drop decimal cents like ",00" or ".00" if 1-2 digits follow the last separator
		if idx := strings.LastIndexAny(numStr, ".,"); idx >= 0 && len(numStr)-idx-1 <= 2 && idx > 0 {
			numStr = numStr[:idx]
		}
		clean := strings.ReplaceAll(strings.ReplaceAll(numStr, ".", ""), ",", "")
		if v, err := strconv.ParseInt(clean, 10, 64); err == nil && v > 0 {
			return v, true
		}
	}
	if v, ok := parseCommaThousandsFromLine(line); ok {
		return v, true
	}
	if m := dotThousandsRegex.FindStringSubmatch(line); len(m) >= 2 {
		clean := strings.ReplaceAll(m[1], ".", "")
		if v, err := strconv.ParseInt(clean, 10, 64); err == nil && v > 0 {
			return v, true
		}
	}
	if m := shortMoneyRegex.FindStringSubmatch(line); len(m) == 3 {
		numStr := strings.ReplaceAll(m[1], ",", ".")
		f, err := strconv.ParseFloat(numStr, 64)
		if err == nil && f > 0 {
			unit := strings.ToLower(m[2])
			mult := 1000.0
			if unit == "jt" || unit == "juta" {
				mult = 1_000_000.0
			}
			return int64(f * mult), true
		}
	}
	// Strip date patterns before checking plain 4+ digit numbers so "2026" isn't read as Rp 2026
	stripped := waDateISORegex.ReplaceAllString(line, " ")
	stripped = waDateSlashRegex.ReplaceAllString(stripped, " ")
	if m := plainIntAmountRegex.FindStringSubmatch(stripped); len(m) >= 2 {
		if v, err := strconv.ParseInt(m[1], 10, 64); err == nil && v > 0 {
			return v, true
		}
	}
	return 0, false
}

func cleanDescFromLine(line string) string {
	s := strings.TrimSpace(line)
	s = strings.TrimLeft(s, "-*•+0123456789.) ")
	s = waDateISORegex.ReplaceAllString(s, "")
	s = waDateSlashRegex.ReplaceAllString(s, "")
	s = waDateShortIDRegex.ReplaceAllString(s, "")
	s = regexp.MustCompile(`(?i)(?:rp\.?|idr)\s*[\d.,]+`).ReplaceAllString(s, "")
	s = commaThousandsRegex.ReplaceAllString(s, "")
	s = dotThousandsRegex.ReplaceAllString(s, "")
	s = shortMoneyRegex.ReplaceAllString(s, "")
	s = regexp.MustCompile(`[:\-–—=]+\s*$`).ReplaceAllString(s, "")
	s = strings.Join(strings.Fields(s), " ")
	return strings.TrimSpace(s)
}

func defaultCategoryForText(txType, text string) string {
	lc := strings.ToLower(text)
	switch {
	case strings.Contains(lc, "popok") || strings.Contains(lc, "pampers") || strings.Contains(lc, "sufor") || strings.Contains(lc, "asi"):
		return "Kebutuhan Bayi"
	case strings.Contains(lc, "listrik") || strings.Contains(lc, "pln") || strings.Contains(lc, "air") || strings.Contains(lc, "wifi") || strings.Contains(lc, "internet"):
		return "Tagihan"
	case strings.Contains(lc, "kopi") || strings.Contains(lc, "makan") || strings.Contains(lc, "nasi") || strings.Contains(lc, "bakso") || strings.Contains(lc, "jajan") || strings.Contains(lc, "snack"):
		return "Makan & Minum"
	case strings.Contains(lc, "bensin") || strings.Contains(lc, "pertamax") || strings.Contains(lc, "parkir") || strings.Contains(lc, "tol") || strings.Contains(lc, "grab") || strings.Contains(lc, "gojek"):
		return "Transportasi"
	case strings.Contains(lc, "gaji") || strings.Contains(lc, "bonus") || strings.Contains(lc, "honor"):
		return "Gaji"
	case txType == "transfer":
		return "Transfer"
	case txType == "receivable":
		return "Piutang"
	case txType == "income":
		return "Pemasukan Lain"
	case txType == "subtotal":
		return "Subtotal"
	case txType == "unclear":
		return "Perlu Dicek"
	default:
		return "Belanja Bulanan"
	}
}

func (s *ToolsService) parseWARecapFallback(rawText string, rules map[string]string) []WARecapRawItem {
	now := time.Now()
	lines := strings.Split(strings.ReplaceAll(rawText, "\r\n", "\n"), "\n")
	currentSection := ""
	currentSectionType := ""
	out := make([]WARecapRawItem, 0)

	for _, rawLine := range lines {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		lc := strings.ToLower(line)

		// Detect standalone section headers (no amount)
		amt, hasAmt := parseAnyLineAmount(line)
		isTotalLine := regexp.MustCompile(`(?i)\b(sub\s*total|subtotal|total|jumlah)\b`).MatchString(line)

		if !hasAmt && !isTotalLine && (strings.HasSuffix(line, ":") || strings.HasPrefix(line, "*") || strings.HasPrefix(line, "#") || regexp.MustCompile(`(?i)^(pengeluaran|pemasukan|transfer|piutang|talangan|kasbon|catatan|rekap)\b`).MatchString(lc)) {
			header := strings.Trim(line, "*#:= ")
			currentSection = header
			hlc := strings.ToLower(header)
			switch {
			case strings.Contains(hlc, "pemasukan") || strings.Contains(hlc, "masuk") || strings.Contains(hlc, "pendapatan"):
				currentSectionType = "income"
			case strings.Contains(hlc, "piutang") || strings.Contains(hlc, "talangan") || strings.Contains(hlc, "kasbon"):
				currentSectionType = "receivable"
			case strings.Contains(hlc, "transfer"):
				currentSectionType = "transfer"
			case strings.Contains(hlc, "pengeluaran") || strings.Contains(hlc, "keluar") || strings.Contains(hlc, "belanja"):
				currentSectionType = "expense"
			default:
				currentSectionType = ""
			}
			continue
		}

		dateStr := parseExplicitDateFromLine(line, now)
		if isTotalLine && hasAmt {
			label := cleanDescFromLine(line)
			if label == "" {
				label = "Subtotal"
			}
			out = append(out, WARecapRawItem{
				Date:        dateStr,
				Description: label,
				Amount:      amt,
				Type:        "subtotal",
				Category:    "Subtotal",
				Section:     currentSection,
				SourceLine:  line,
				Note:        "Baris subtotal dari teks",
			})
			continue
		}

		if !hasAmt {
			// Skip pure greeting/separator lines
			if strings.Trim(line, "-=_* ") == "" || len(line) < 4 {
				continue
			}
			out = append(out, WARecapRawItem{
				Date:        dateStr,
				Description: line,
				Amount:      0,
				Type:        "unclear",
				Category:    "Perlu Dicek",
				Section:     currentSection,
				SourceLine:  line,
				Note:        "Nominal tidak terbaca atau ambigu — mohon cek manual.",
			})
			continue
		}

		// Determine type
		txType := currentSectionType
		note := ""
		switch {
		case strings.Contains(lc, "piutang") || strings.Contains(lc, "talang") || strings.Contains(lc, "kasbon") || strings.Contains(lc, "dipinjam") || strings.Contains(lc, "belum diganti"):
			txType = "receivable"
		case strings.Contains(lc, "transfer") || strings.Contains(lc, " tf ") || strings.HasPrefix(lc, "tf "):
			txType = "transfer"
		case strings.Contains(lc, "gaji") || strings.Contains(lc, "masuk") || strings.Contains(lc, "terima") || strings.Contains(lc, "bonus") || strings.Contains(lc, "refund"):
			txType = "income"
		case txType == "":
			if strings.Contains(lc, "?") || strings.Contains(lc, "belum jelas") || strings.Contains(lc, "lupa") || strings.Contains(lc, "kayaknya") {
				txType = "unclear"
				note = "Teks terasa ambigu — mohon tentukan tipe transaksi."
			} else {
				txType = "expense"
			}
		}
		if strings.Contains(lc, "?") || strings.Contains(lc, "belum jelas") || strings.Contains(lc, "lupa") {
			txType = "unclear"
			note = "Teks mengandung tanda ambigu — mohon verifikasi manual."
		}

		desc := cleanDescFromLine(line)
		if desc == "" {
			desc = line
		}
		cat := defaultCategoryForText(txType, desc)
		if _, ruleCat := matchCategoryRule(rules, desc+" "+line); ruleCat != "" {
			cat = ruleCat
		}

		out = append(out, WARecapRawItem{
			Date:        dateStr,
			Description: desc,
			Amount:      amt,
			Type:        txType,
			Category:    cat,
			Section:     currentSection,
			SourceLine:  line,
			Note:        note,
		})
	}
	return out
}

func (s *ToolsService) callGeminiWARecap(ctx context.Context, rawText string, rules map[string]string, wallets []domain.Wallet) ([]WARecapRawItem, string, error) {
	if s.geminiAPIKey == "" {
		return nil, "", errors.New("gemini api key belum dikonfigurasi")
	}
	walletNames := make([]string, 0, len(wallets))
	for _, w := range wallets {
		walletNames = append(walletNames, w.Name)
	}
	ruleLines := make([]string, 0, len(rules))
	for k, v := range rules {
		ruleLines = append(ruleLines, fmt.Sprintf("- \"%s\" => \"%s\"", k, v))
	}
	sort.Strings(ruleLines)
	rulesBlock := "Belum ada aturan khusus."
	if len(ruleLines) > 0 {
		rulesBlock = strings.Join(ruleLines, "\n")
	}

	prompt := fmt.Sprintf(`Kamu adalah asisten pencatatan keuangan keluarga Indonesia.
Tugas: ekstrak SEMUA baris item dari teks rekap WhatsApp berikut menjadi JSON terstruktur.

ATURAN WAJIB:
1. KOMA (,) dan TITIK (.) pada nominal uang adalah PEMISAH RIBUAN. Contoh: "25,000" = 25000, "1,250,000" = 1250000, "50rb"/"50k" = 50000, "1,5jt" = 1500000. Output amount HARUS integer rupiah tanpa desimal.
2. JANGAN MENGARANG angka atau tanggal. Jika tanggal tidak tertulis jelas di teks untuk baris tersebut, isi date dengan string kosong "".
3. Jika baris ambigu (nominal hilang, maksud tidak jelas, atau ada tanda tanya/keraguan), beri type "unclear" dan tulis alasan singkat pada note.
4. Baris total/subtotal/jumlah dari teks WA WAJIB dimasukkan dengan type "subtotal" agar server bisa memverifikasi hitungannya.
5. Baris piutang/talangan/kasbon/dipinjam beri type "receivable".
6. Gunakan daftar wallet berikut hanya sebagai konteks: %s.
7. Ikuti koreksi kategori yang sudah dipelajari dari user berikut:
%s

Format field:
- date: "YYYY-MM-DD" atau "" (kosong jika tidak disebut di teks)
- description: deskripsi singkat item
- amount: integer rupiah (>= 0)
- type: salah satu dari "income", "expense", "transfer", "receivable", "subtotal", "unclear"
- category: kategori Bahasa Indonesia singkat (hormati aturan user di atas)
- section: nama bagian/judul di atas baris (atau "" jika tidak ada)
- sourceLine: salinan PERSIS baris asli dari teks WA
- note: catatan tambahan/alasan ambigu atau kosong ""

TEKS REKAP WA:
%s`, strings.Join(walletNames, ", "), rulesBlock, rawText)

	schema := map[string]any{
		"type": "OBJECT",
		"properties": map[string]any{
			"items": map[string]any{
				"type": "ARRAY",
				"items": map[string]any{
					"type": "OBJECT",
					"properties": map[string]any{
						"date":        map[string]any{"type": "STRING"},
						"description": map[string]any{"type": "STRING"},
						"amount":      map[string]any{"type": "INTEGER"},
						"type": map[string]any{
							"type": "STRING",
							"enum": []string{"income", "expense", "transfer", "receivable", "subtotal", "unclear"},
						},
						"category":   map[string]any{"type": "STRING"},
						"section":    map[string]any{"type": "STRING"},
						"sourceLine": map[string]any{"type": "STRING"},
						"note":       map[string]any{"type": "STRING"},
					},
					"required": []string{"date", "description", "amount", "type", "category", "section", "sourceLine", "note"},
				},
			},
		},
		"required": []string{"items"},
	}

	reqBody := map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]any{{"text": prompt}}},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"responseSchema":   schema,
			"temperature":      0.1,
		},
	}
	rawReq, err := json.Marshal(reqBody)
	if err != nil {
		return nil, "", err
	}

	modelsToTry := s.geminiModelsToTry()

	var lastErr error
	for _, model := range modelsToTry {
		gCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		endpoint := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent", model)
		httpReq, err := http.NewRequestWithContext(gCtx, http.MethodPost, endpoint, bytes.NewReader(rawReq))
		if err != nil {
			cancel()
			return nil, "", err
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("x-goog-api-key", s.geminiAPIKey)

		resp, err := http.DefaultClient.Do(httpReq)
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		_ = resp.Body.Close()
		cancel()
		if err != nil {
			lastErr = err
			continue
		}
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("gemini %s status %d", model, resp.StatusCode)
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return nil, "", fmt.Errorf("gemini %s status %d", model, resp.StatusCode)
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
			lastErr = err
			continue
		}
		if len(gResp.Candidates) == 0 || len(gResp.Candidates[0].Content.Parts) == 0 {
			lastErr = errors.New("gemini tidak mengembalikan hasil")
			continue
		}
		jsonText := strings.TrimSpace(gResp.Candidates[0].Content.Parts[0].Text)
		jsonText = strings.TrimPrefix(jsonText, "```json")
		jsonText = strings.TrimPrefix(jsonText, "```")
		jsonText = strings.TrimSuffix(jsonText, "```")
		jsonText = strings.TrimSpace(jsonText)

		var parsed struct {
			Items []WARecapRawItem `json:"items"`
		}
		if err := json.Unmarshal([]byte(jsonText), &parsed); err != nil {
			lastErr = err
			continue
		}
		return parsed.Items, model, nil
	}
	return nil, "", lastErr
}

func (s *ToolsService) askGeminiFinancialQA(ctx context.Context, familyID, question string) (string, error) {
	month := time.Now().Format("2006-01")
	dash, err := s.finance.ComputeDashboard(ctx, familyID, month)
	if err != nil {
		return "", err
	}
	prompt := fmt.Sprintf(
		"Kamu adalah asisten keuangan keluarga AyFa yang hangat dan ringkas (Bahasa Indonesia). "+
			"Ringkasan bulan %s: Total Saldo Rp %d, Uang Bebas Rp %d, Pemasukan Rp %d, Pengeluaran Rp %d, Tagihan Belum Dibayar Rp %d. "+
			"Jawab pertanyaan pengguna secara singkat, jelas, dan akurat tanpa mengarang angka.\nPertanyaan: %s",
		month, dash.TotalBalance, dash.FreeCash, dash.MonthlySummary.TotalIncome, dash.MonthlySummary.TotalExpense, dash.UnpaidBills, question,
	)
	reqBody := map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]any{{"text": prompt}}},
		},
		"generationConfig": map[string]any{
			"temperature": 0.3,
		},
	}
	rawReq, _ := json.Marshal(reqBody)
	var lastErr error
	for _, model := range s.geminiModelsToTry() {
		gCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
		endpoint := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent", model)
		httpReq, err := http.NewRequestWithContext(gCtx, http.MethodPost, endpoint, bytes.NewReader(rawReq))
		if err != nil {
			cancel()
			return "", err
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("x-goog-api-key", s.geminiAPIKey)
		resp, err := http.DefaultClient.Do(httpReq)
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		_ = resp.Body.Close()
		cancel()
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("gemini qa %s status %d", model, resp.StatusCode)
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return "", fmt.Errorf("gemini qa %s status %d", model, resp.StatusCode)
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
			lastErr = err
			continue
		}
		if len(gResp.Candidates) == 0 || len(gResp.Candidates[0].Content.Parts) == 0 {
			lastErr = errors.New("empty qa response")
			continue
		}
		return strings.TrimSpace(gResp.Candidates[0].Content.Parts[0].Text), nil
	}
	if lastErr != nil {
		return "", lastErr
	}
	return "", errors.New("empty qa response")
}

// ParseWARecap parses, validates, reconciles subtotals, and checks duplicates WITHOUT writing to the database.
func (s *ToolsService) ParseWARecap(ctx context.Context, familyID, rawText string) (*WARecapParseResponse, error) {
	rawText = strings.TrimSpace(rawText)
	if rawText == "" {
		return nil, errors.New("teks rekap WA tidak boleh kosong")
	}
	if len(rawText) > 25000 {
		return nil, errors.New("teks rekap terlalu panjang (maks. 25.000 karakter)")
	}

	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	rules := make(map[string]string, len(fam.CategoryRules))
	for k, v := range fam.CategoryRules {
		rules[k] = v
	}
	wallets, _ := s.store.ListWallets(ctx, familyID, false)
	existingTxs, _ := s.store.ListTransactions(ctx, familyID, false)

	recapHash := computeRecapHash(rawText)
	rekapDup := false
	rekapDupMsg := ""
	for _, imp := range fam.RecapImports {
		if imp.Hash == recapHash {
			rekapDup = true
			rekapDupMsg = fmt.Sprintf("Rekap ini pernah diimpor sebelumnya pada %s (%d item). Semua baris ditandai kemungkinan duplikat.", imp.ImportedAt.Format("02 Jan 2006 15:04"), imp.ItemCount)
			break
		}
	}

	var (
		rawItems     []WARecapRawItem
		parserSource = "fallback"
		usedModel    = "parser-lokal"
		warnings     = make([]string, 0)
	)

	if s.waRecapLLM != nil {
		items, model, err := s.waRecapLLM(ctx, rawText, rules, wallets)
		if err != nil {
			warnings = append(warnings, "Gemini gagal merespons, dialihkan ke parser lokal: "+err.Error())
			rawItems = s.parseWARecapFallback(rawText, rules)
		} else {
			rawItems = items
			parserSource = "gemini"
			usedModel = model
		}
	} else if s.geminiAPIKey != "" {
		items, model, err := s.callGeminiWARecap(ctx, rawText, rules, wallets)
		if err != nil {
			warnings = append(warnings, "Gemini API gagal merespons, dialihkan ke parser lokal: "+err.Error())
			rawItems = s.parseWARecapFallback(rawText, rules)
		} else {
			rawItems = items
			parserSource = "gemini"
			usedModel = model
		}
	} else {
		rawItems = s.parseWARecapFallback(rawText, rules)
		warnings = append(warnings, "GEMINI_API_KEY belum dipasang di backend — menggunakan parser lokal. Pasang GEMINI_API_KEY di Vercel ayfa-api untuk akurasi Gemini 2.5 Pro.")
	}

	if rekapDup {
		warnings = append(warnings, rekapDupMsg)
	}

	// Validate, guard comma-thousands, apply learned category rules, detect duplicates
	reviewItems := make([]WARecapReviewItem, 0, len(rawItems))
	seenIntra := make(map[string]int)
	summary := WARecapSummary{}
	now := time.Now()

	for i, raw := range rawItems {
		notes := make([]string, 0)
		txType := strings.ToLower(strings.TrimSpace(raw.Type))
		if !validWARecapTypes[txType] {
			txType = "unclear"
			notes = append(notes, "Tipe tidak dikenali, diubah ke unclear.")
		}

		// Date validation (never fabricate dates)
		dateStr := strings.TrimSpace(raw.Date)
		if dateStr != "" {
			if _, err := time.Parse("2006-01-02", dateStr); err != nil {
				notes = append(notes, fmt.Sprintf("Format tanggal %q tidak valid, dikosongkan.", dateStr))
				dateStr = ""
			}
		}

		// Amount validation + comma-thousands guard
		amt := raw.Amount
		if amt < 0 {
			amt = -amt
			notes = append(notes, "Nominal negatif dinormalisasi ke positif.")
		}
		if lineAmt, ok := parseCommaThousandsFromLine(raw.SourceLine); ok {
			if amt > 0 && amt*1000 == lineAmt {
				amt = lineAmt
				notes = append(notes, fmt.Sprintf("Koreksi otomatis pemisah ribuan koma: %d.", lineAmt))
			} else if amt == 0 {
				amt = lineAmt
				notes = append(notes, fmt.Sprintf("Nominal dipulihkan dari baris asli: %d.", lineAmt))
			}
		}
		if txType != "subtotal" && amt == 0 {
			txType = "unclear"
			notes = append(notes, "Nominal 0 / belum terbaca.")
		}

		desc := strings.TrimSpace(raw.Description)
		cat := strings.TrimSpace(raw.Category)
		if cat == "" {
			cat = defaultCategoryForText(txType, desc)
		}

		ruleApplied := ""
		if txType != "subtotal" {
			if kw, ruleCat := matchCategoryRule(rules, desc+" "+raw.SourceLine); ruleCat != "" {
				cat = ruleCat
				ruleApplied = kw
			}
		}

		possibleDup := false
		dupReason := ""
		if txType != "subtotal" {
			if rekapDup {
				possibleDup = true
				dupReason = "Rekap yang sama pernah diimpor sebelumnya."
			}
			// Check intra-recap duplicate
			intraKey := fmt.Sprintf("%s|%s|%d", dateStr, normalizeKeyword(desc), amt)
			if prevIdx, exists := seenIntra[intraKey]; exists && amt > 0 {
				possibleDup = true
				if dupReason == "" {
					dupReason = fmt.Sprintf("Duplikat dengan baris #%d di rekap ini.", prevIdx+1)
				}
			} else {
				seenIntra[intraKey] = i
			}
			// Check existing transactions in DB
			if !possibleDup && amt > 0 && (txType == "income" || txType == "expense" || txType == "transfer") {
				descKw := normalizeKeyword(extractLearnKeyword(desc))
				for _, ex := range existingTxs {
					if ex.AmountIDR != amt || ex.Type != txType {
						continue
					}
					if dateStr != "" && ex.Date == dateStr {
						possibleDup = true
						dupReason = fmt.Sprintf("Cocok dengan transaksi %s (%s, Rp %d).", ex.Date, ex.Category, ex.AmountIDR)
						break
					}
					if dateStr == "" && descKw != "" {
						exText := normalizeKeyword(ex.Note + " " + ex.Category)
						if exDate, err := time.Parse("2006-01-02", ex.Date); err == nil && now.Sub(exDate).Hours() <= 14*24 {
							if strings.Contains(exText, descKw) {
								possibleDup = true
								dupReason = fmt.Sprintf("Kemungkinan sama dengan transaksi %s (%s).", ex.Date, ex.Note)
								break
							}
						}
					}
				}
			}
		}

		selected := (txType == "income" || txType == "expense" || txType == "transfer" || txType == "receivable") && amt > 0 && !possibleDup

		rev := WARecapReviewItem{
			Index:                 i,
			Selected:              selected,
			Date:                  dateStr,
			Description:           desc,
			Amount:                amt,
			Type:                  txType,
			Category:              cat,
			OriginalCategory:      cat,
			CategoryRuleApplied:   ruleApplied,
			SuggestedLearnKeyword: extractLearnKeyword(desc),
			Section:               strings.TrimSpace(raw.Section),
			SourceLine:            strings.TrimSpace(raw.SourceLine),
			Note:                  strings.TrimSpace(raw.Note),
			PossibleDuplicate:     possibleDup,
			DuplicateReason:       dupReason,
			ValidationNotes:       notes,
		}
		reviewItems = append(reviewItems, rev)

		switch txType {
		case "income":
			summary.TotalIncome += amt
			summary.ItemCount++
		case "expense":
			summary.TotalExpense += amt
			summary.ItemCount++
		case "transfer":
			summary.TotalTransfer += amt
			summary.ItemCount++
		case "receivable":
			summary.TotalReceivable += amt
			summary.ItemCount++
		case "subtotal":
			summary.SubtotalCount++
		case "unclear":
			summary.UnclearCount++
		}
		if possibleDup {
			summary.DuplicateCount++
		}
	}

	// Subtotal reconciliation
	subtotalChecks := make([]WARecapSubtotalCheck, 0)
	for i, it := range reviewItems {
		if it.Type != "subtotal" {
			continue
		}
		lcLabel := strings.ToLower(it.Description + " " + it.SourceLine)
		filterType := ""
		switch {
		case strings.Contains(lcLabel, "pengeluaran") || strings.Contains(lcLabel, "keluar") || strings.Contains(lcLabel, "belanja"):
			filterType = "expense"
		case strings.Contains(lcLabel, "pemasukan") || strings.Contains(lcLabel, "masuk"):
			filterType = "income"
		case strings.Contains(lcLabel, "piutang") || strings.Contains(lcLabel, "talang"):
			filterType = "receivable"
		case strings.Contains(lcLabel, "transfer"):
			filterType = "transfer"
		}

		// Sum matching preceding non-subtotal items in same section (or all if section empty / grand total)
		useSection := it.Section != "" && !strings.Contains(lcLabel, "grand total") && !strings.Contains(lcLabel, "total semua")
		var calc int64
		for j := 0; j < i; j++ {
			prev := reviewItems[j]
			if prev.Type == "subtotal" || prev.Type == "unclear" {
				continue
			}
			if useSection && !strings.EqualFold(prev.Section, it.Section) {
				continue
			}
			if filterType != "" && prev.Type != filterType {
				continue
			}
			calc += prev.Amount
		}
		// If section had zero matched rows, fall back to summing all preceding non-subtotal rows of matching type
		if calc == 0 && useSection {
			for j := 0; j < i; j++ {
				prev := reviewItems[j]
				if prev.Type == "subtotal" || prev.Type == "unclear" {
					continue
				}
				if filterType != "" && prev.Type != filterType {
					continue
				}
				calc += prev.Amount
			}
		}

		diff := it.Amount - calc
		matched := diff == 0
		status := "matched"
		if !matched {
			status = "mismatch"
			warnings = append(warnings, fmt.Sprintf("Subtotal %q tidak cocok: di WA Rp %d, terhitung Rp %d (selisih Rp %d).", it.Description, it.Amount, calc, diff))
		}
		subtotalChecks = append(subtotalChecks, WARecapSubtotalCheck{
			Section:          it.Section,
			Label:            it.Description,
			SourceLine:       it.SourceLine,
			ExpectedAmount:   it.Amount,
			CalculatedAmount: calc,
			Difference:       diff,
			Matched:          matched,
			Status:           status,
		})
	}

	return &WARecapParseResponse{
		ParserSource:          parserSource,
		Model:                 usedModel,
		RecapHash:             recapHash,
		RekapDuplicate:        rekapDup,
		RekapDuplicateMessage: rekapDupMsg,
		Items:                 reviewItems,
		SubtotalChecks:        subtotalChecks,
		Warnings:              warnings,
		Summary:               summary,
		CategoryRules:         rules,
		RequiresConfirmation:  true,
	}, nil
}

func (s *ToolsService) ConfirmWARecap(ctx context.Context, familyID string, in WARecapConfirmInput, actor *domain.Member) (*WARecapConfirmResult, error) {
	if len(in.Items) == 0 {
		return nil, errors.New("pilih minimal 1 item untuk disimpan")
	}
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	if fam.CategoryRules == nil {
		fam.CategoryRules = make(map[string]string)
	}
	defaultDate := strings.TrimSpace(in.DefaultDate)
	if defaultDate == "" {
		defaultDate = time.Now().Format("2006-01-02")
	}
	hashPrefix := strings.TrimSpace(in.RecapHash)
	if len(hashPrefix) > 12 {
		hashPrefix = hashPrefix[:12]
	}
	if hashPrefix == "" {
		hashPrefix = uuid.NewString()[:12]
	}

	// Pre-validate every confirmed item before saving anything
	for i, it := range in.Items {
		t := strings.ToLower(strings.TrimSpace(it.Type))
		if t == "unclear" || t == "subtotal" || (t != "income" && t != "expense" && t != "transfer" && t != "receivable") {
			return nil, fmt.Errorf("baris %d (%s) masih bertipe %q — ubah ke masuk/keluar/transfer/piutang atau hapus centang sebelum menyimpan", i+1, it.Description, it.Type)
		}
		if it.Amount <= 0 {
			return nil, fmt.Errorf("baris %d (%s) harus memiliki nominal lebih dari 0", i+1, it.Description)
		}
		if t == "transfer" {
			wid := firstNonEmpty(it.WalletID, in.DefaultWalletID)
			if wid == "" || it.ToWalletID == "" || wid == it.ToWalletID {
				return nil, fmt.Errorf("baris transfer %d (%s) wajib memilih wallet asal dan tujuan yang berbeda", i+1, it.Description)
			}
		} else if t != "receivable" && firstNonEmpty(it.WalletID, in.DefaultWalletID) == "" {
			return nil, errors.New("pilih wallet default terlebih dahulu")
		}
	}

	res := &WARecapConfirmResult{
		LearnedRules: make(map[string]string),
	}
	now := time.Now()

	for i, it := range in.Items {
		t := strings.ToLower(strings.TrimSpace(it.Type))
		dateStr := firstNonEmpty(it.Date, defaultDate)
		cat := firstNonEmpty(it.Category, defaultCategoryForText(t, it.Description))
		note := strings.TrimSpace(it.Description)
		if extra := strings.TrimSpace(it.Note); extra != "" && extra != note {
			note = note + " • " + extra
		}

		if t == "receivable" {
			debt := &domain.Debt{
				ID:              "dbt-" + uuid.NewString()[:8],
				Name:            firstNonEmpty(it.Description, "Piutang"),
				Kind:            "piutang",
				Direction:       "owed",
				Counterparty:    firstNonEmpty(it.Note, firstNonEmpty(it.Section, it.Description)),
				TotalAmount:     it.Amount,
				RemainingAmount: it.Amount,
				CreatedAt:       now,
			}
			if err := s.store.SaveDebt(ctx, familyID, debt, actor, "create"); err != nil {
				return nil, err
			}
			res.SavedReceivables++
			res.TotalAmount += it.Amount
		} else {
			alloc := it.AllocationGroup
			if alloc != "needs" && alloc != "wants" && alloc != "savings" {
				if t == "transfer" {
					alloc = "savings"
				} else {
					alloc = "needs"
				}
			}
			book := it.Book
			if book != "keluarga" && book != "usaha" {
				book = "keluarga"
			}
			clientID := fmt.Sprintf("wa-%s-%d", hashPrefix, it.Index)
			if it.Index == 0 && i > 0 {
				clientID = fmt.Sprintf("wa-%s-%d", hashPrefix, i)
			}
			_, wasDup, err := s.finance.CreateTransaction(ctx, familyID, &domain.Transaction{
				Type:            t,
				Book:            book,
				WalletID:        firstNonEmpty(it.WalletID, in.DefaultWalletID),
				ToWalletID:      it.ToWalletID,
				Category:        cat,
				AllocationGroup: alloc,
				Amount:          it.Amount,
				Note:            note,
				Date:            dateStr,
				ClientTxID:      clientID,
			}, actor)
			if err != nil {
				return nil, err
			}
			if wasDup {
				res.Deduplicated++
			} else {
				res.SavedTransactions++
				res.TotalAmount += it.Amount
			}
		}

		// Remember user's category correction (e.g. "popok" -> "Kebutuhan Bayi")
		origCat := strings.TrimSpace(it.OriginalCategory)
		if cat != "" && (!strings.EqualFold(cat, origCat) || strings.TrimSpace(it.LearnKeyword) != "") {
			kw := normalizeKeyword(firstNonEmpty(it.LearnKeyword, extractLearnKeyword(it.Description)))
			if len(kw) >= 2 && len(fam.CategoryRules) < 200 {
				fam.CategoryRules[kw] = cat
				res.LearnedRules[kw] = cat
			}
		}
	}

	if in.RecapHash != "" {
		fam.RecapImports = append(fam.RecapImports, domain.RecapImportLog{
			Hash:        in.RecapHash,
			ImportedAt:  now,
			ItemCount:   res.SavedTransactions + res.SavedReceivables,
			TotalAmount: res.TotalAmount,
		})
		if len(fam.RecapImports) > 50 {
			fam.RecapImports = fam.RecapImports[len(fam.RecapImports)-50:]
		}
	}
	_ = s.store.UpdateFamily(ctx, fam)

	return res, nil
}

func (s *ToolsService) ListCategoryRules(ctx context.Context, familyID string) (map[string]string, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(fam.CategoryRules))
	for k, v := range fam.CategoryRules {
		out[k] = v
	}
	return out, nil
}

func (s *ToolsService) UpsertCategoryRule(ctx context.Context, familyID, keyword, category string) (map[string]string, error) {
	kw := normalizeKeyword(keyword)
	cat := strings.TrimSpace(category)
	if len(kw) < 2 {
		return nil, errors.New("kata kunci minimal 2 karakter")
	}
	if cat == "" {
		return nil, errors.New("kategori wajib diisi")
	}
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	if fam.CategoryRules == nil {
		fam.CategoryRules = make(map[string]string)
	}
	if len(fam.CategoryRules) >= 200 {
		if _, exists := fam.CategoryRules[kw]; !exists {
			return nil, errors.New("batas maksimum aturan kategori tercapai")
		}
	}
	fam.CategoryRules[kw] = cat
	if err := s.store.UpdateFamily(ctx, fam); err != nil {
		return nil, err
	}
	return s.ListCategoryRules(ctx, familyID)
}

func (s *ToolsService) DeleteCategoryRule(ctx context.Context, familyID, keyword string) (map[string]string, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	if fam.CategoryRules != nil {
		nk := normalizeKeyword(keyword)
		delete(fam.CategoryRules, nk)
		delete(fam.CategoryRules, strings.ToLower(strings.TrimSpace(keyword)))
		_ = s.store.UpdateFamily(ctx, fam)
	}
	return s.ListCategoryRules(ctx, familyID)
}
