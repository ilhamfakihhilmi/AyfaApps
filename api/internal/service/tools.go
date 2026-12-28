package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/xuri/excelize/v2"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type WARecapLLMFunc func(ctx context.Context, rawText string, rules map[string]string, wallets []domain.Wallet) ([]WARecapRawItem, string, error)

type ReceiptLLMFunc func(ctx context.Context, in ReceiptInput, wallets []domain.Wallet, rules map[string]string) (*DraftTransaction, error)

type VoiceLLMFunc func(ctx context.Context, in VoiceParseInput, famCtx VoiceFamilyContext) (*VoiceRawOutput, string, error)

type AdvisorLLMFunc func(ctx context.Context, metrics FinancialAdviceMetrics, rules []AdvisorInsightItem) (*AIAdvisorContent, error)

type ToolsService struct {
	store        repository.Store
	finance      *FinanceService
	geminiAPIKey string
	geminiModel  string
	waRecapLLM   WARecapLLMFunc
	receiptLLM   ReceiptLLMFunc
	voiceLLM     VoiceLLMFunc
	advisorLLM   AdvisorLLMFunc
	advisorMu    sync.RWMutex
	advisorCache map[string]cachedAIAdvice
}

func NewToolsService(store repository.Store, finance *FinanceService, geminiAPIKey string) *ToolsService {
	return &ToolsService{
		store:        store,
		finance:      finance,
		geminiAPIKey: strings.TrimSpace(geminiAPIKey),
		geminiModel:  "gemini-2.5-flash",
		advisorCache: make(map[string]cachedAIAdvice),
	}
}

func (s *ToolsService) SetAdvisorLLM(fn AdvisorLLMFunc) {
	s.advisorLLM = fn
}

func (s *ToolsService) SetGeminiModel(model string) {
	if m := strings.TrimSpace(model); m != "" {
		s.geminiModel = m
	}
}

func (s *ToolsService) GeminiModel() string {
	if s.geminiModel == "" {
		return "gemini-2.5-flash"
	}
	return s.geminiModel
}

func (s *ToolsService) geminiModelsToTry() []string {
	candidates := []string{s.GeminiModel(), "gemini-2.5-flash", "gemini-flash-latest"}
	seen := make(map[string]bool, len(candidates))
	out := make([]string, 0, len(candidates))
	for _, m := range candidates {
		m = strings.TrimSpace(m)
		if m != "" && !seen[m] {
			seen[m] = true
			out = append(out, m)
		}
	}
	return out
}

func (s *ToolsService) SetWARecapLLM(fn WARecapLLMFunc) {
	s.waRecapLLM = fn
}

func (s *ToolsService) SetReceiptLLM(fn ReceiptLLMFunc) {
	s.receiptLLM = fn
}

func (s *ToolsService) SetVoiceLLM(fn VoiceLLMFunc) {
	s.voiceLLM = fn
}

func (s *ToolsService) HasVisionAI() bool {
	return s.geminiAPIKey != ""
}

type ReceiptLineItem struct {
	Name  string `json:"name"`
	Qty   int    `json:"qty"`
	Price int64  `json:"price"`
}

type DraftTransaction struct {
	Type                 string            `json:"type"`
	Book                 string            `json:"book"`
	WalletID             string            `json:"walletId"`
	WalletName           string            `json:"walletName,omitempty"`
	ToWalletID           string            `json:"toWalletId,omitempty"`
	ToWalletName         string            `json:"toWalletName,omitempty"`
	Category             string            `json:"category"`
	AllocationGroup      string            `json:"allocationGroup"`
	Amount               int64             `json:"amount"`
	Note                 string            `json:"note"`
	Date                 string            `json:"date"`
	Merchant             string            `json:"merchant,omitempty"`
	Items                []ReceiptLineItem `json:"items,omitempty"`
	ExtractionSource     string            `json:"extractionSource,omitempty"`
	ExtractionModel      string            `json:"extractionModel,omitempty"`
	Confidence           string            `json:"confidence,omitempty"` // high | medium | low
	Reasoning            string            `json:"reasoning,omitempty"`
	RawText              string            `json:"rawText,omitempty"`
	RequiresConfirmation bool              `json:"requiresConfirmation"`
}

type ReceiptInput struct {
	Filename   string
	MimeType   string
	ImageBytes []byte
	TextHint   string
	OCRText    string
}

type AIChatResponse struct {
	Reply                string            `json:"reply"`
	DraftTransaction     *DraftTransaction `json:"draftTransaction,omitempty"`
	RequiresConfirmation bool              `json:"requiresConfirmation"`
}

var (
	amountRegex = regexp.MustCompile(`(?i)(?:rp\.?\s*)?(\d+(?:[.,]\d{3})*(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)?`)
	idWordNums  = map[string]int64{
		"nol": 0, "satu": 1, "se": 1, "dua": 2, "tiga": 3, "empat": 4,
		"lima": 5, "enam": 6, "tujuh": 7, "delapan": 8, "sembilan": 9,
		"sepuluh": 10, "sebelas": 11, "seratus": 100, "seribu": 1000, "sejuta": 1000000,
	}
	idWordMultipliers = map[string]bool{
		"belas": true, "puluh": true, "ratus": true, "ribu": true, "juta": true, "setengah": true,
	}
)

func parseSpokenIndonesianAmount(text string) int64 {
	words := strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	})
	var best int64
	i := 0
	for i < len(words) {
		w := words[i]
		if _, ok := idWordNums[w]; !ok && !idWordMultipliers[w] {
			i++
			continue
		}
		var total, current int64
		matched := false
		for i < len(words) {
			tok := words[i]
			if v, ok := idWordNums[tok]; ok {
				if tok == "seribu" {
					total += 1000
					current = 0
				} else if tok == "sejuta" {
					total += 1000000
					current = 0
				} else if tok == "seratus" {
					current += 100
				} else {
					current += v
				}
				matched = true
				i++
				continue
			}
			switch tok {
			case "belas":
				if current == 0 {
					current = 10
				} else {
					current += 10
				}
				matched = true
				i++
			case "puluh":
				if current == 0 {
					current = 10
				} else {
					hundreds := (current / 100) * 100
					rem := current % 100
					if rem == 0 {
						rem = 1
					}
					current = hundreds + rem*10
				}
				matched = true
				i++
			case "ratus":
				if current == 0 {
					current = 100
				} else {
					current *= 100
				}
				matched = true
				i++
			case "setengah":
				// e.g. "dua setengah juta" -> 2.500.000, "setengah juta" -> 500.000
				if i+1 < len(words) && words[i+1] == "juta" {
					total += current*1000000 + 500000
					current = 0
					i += 2
					matched = true
					continue
				}
				if i+1 < len(words) && words[i+1] == "ribu" {
					total += current*1000 + 500
					current = 0
					i += 2
					matched = true
					continue
				}
				i++
			case "ribu":
				if current == 0 {
					current = 1
				}
				total += current * 1000
				current = 0
				matched = true
				i++
			case "juta":
				if current == 0 {
					current = 1
				}
				total += current * 1000000
				current = 0
				matched = true
				i++
			default:
				goto endRun
			}
		}
	endRun:
		val := total + current
		if matched && val > best {
			best = val
		}
	}
	return best
}

func parseIndonesianAmount(text string) int64 {
	m := amountRegex.FindStringSubmatch(text)
	if len(m) >= 2 {
		numStr := strings.TrimSpace(m[1])
		unit := ""
		if len(m) >= 3 {
			unit = strings.ToLower(m[2])
		}
		// Convert using integer arithmetic only.
		if unit == "jt" || unit == "juta" {
			if strings.ContainsAny(numStr, ".,") {
				parts := regexp.MustCompile(`[.,]`).Split(numStr, 2)
				whole, _ := strconv.ParseInt(parts[0], 10, 64)
				fracStr := parts[1]
				var mult int64 = 1000000
				fracVal, _ := strconv.ParseInt(fracStr, 10, 64)
				for i := 0; i < len(fracStr); i++ {
					mult /= 10
				}
				return whole*1000000 + fracVal*mult
			}
			whole, _ := strconv.ParseInt(numStr, 10, 64)
			return whole * 1000000
		}
		if unit == "rb" || unit == "ribu" || unit == "k" {
			if strings.ContainsAny(numStr, ".,") {
				parts := regexp.MustCompile(`[.,]`).Split(numStr, 2)
				if len(parts[1]) <= 2 {
					whole, _ := strconv.ParseInt(parts[0], 10, 64)
					var mult int64 = 1000
					fracVal, _ := strconv.ParseInt(parts[1], 10, 64)
					for i := 0; i < len(parts[1]); i++ {
						mult /= 10
					}
					return whole*1000 + fracVal*mult
				}
			}
			clean := strings.ReplaceAll(strings.ReplaceAll(numStr, ".", ""), ",", "")
			whole, _ := strconv.ParseInt(clean, 10, 64)
			return whole * 1000
		}
		clean := strings.ReplaceAll(strings.ReplaceAll(numStr, ".", ""), ",", "")
		val, _ := strconv.ParseInt(clean, 10, 64)
		if val >= 100 {
			return val
		}
		if spoken := parseSpokenIndonesianAmount(text); spoken >= 100 {
			return spoken
		}
		return val
	}
	return parseSpokenIndonesianAmount(text)
}

func parseRelativeDate(text string, now time.Time) string {
	lower := strings.ToLower(text)
	if strings.Contains(lower, "kemarin") {
		return now.AddDate(0, 0, -1).Format("2006-01-02")
	}
	if strings.Contains(lower, "lusa") {
		return now.AddDate(0, 0, 2).Format("2006-01-02")
	}
	daysAgoRe := regexp.MustCompile(`(\d+)\s+hari\s+(?:yang\s+)?lalu`)
	if m := daysAgoRe.FindStringSubmatch(lower); len(m) == 2 {
		if n, err := strconv.Atoi(m[1]); err == nil && n > 0 && n <= 60 {
			return now.AddDate(0, 0, -n).Format("2006-01-02")
		}
	}
	if strings.Contains(lower, "dua hari lalu") || strings.Contains(lower, "dua hari yang lalu") {
		return now.AddDate(0, 0, -2).Format("2006-01-02")
	}
	return extractReceiptDate(text)
}

func formatRupiahSimple(v int64) string {
	neg := v < 0
	if neg {
		v = -v
	}
	s := strconv.FormatInt(v, 10)
	var out []byte
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			out = append(out, '.')
		}
		out = append(out, byte(c))
	}
	if neg {
		return "-Rp " + string(out)
	}
	return "Rp " + string(out)
}

var foodDrinkKeywords = []string{
	"seblak", "kebab", "kopi", "makan", "minum", "bakso", "mie", "soto", "sate",
	"ayam", "nasi", "warteg", "resto", "cafe", "kafe", "jajan", "boba", "es teh",
	"jus", "sarapan", "gorengan", "martabak", "pizza", "burger", "sushi", "roti",
	"kue", "snack", "cemilan", "gofood", "grabfood", "shopeefood", "warung",
	"kantin", "nongkrong", "teh", "susu kocok", "geprek", "padang", "pecel",
	"siomay", "batagor", "cilok", "cireng", "bubur", "dimsum", "ramen",
}

// AutoCategorizeExpense picks the best expense category, always prioritizing learned user rules.
func AutoCategorizeExpense(text string, rules map[string]string) (category, allocGroup string) {
	if _, ruleCat := matchCategoryRule(rules, text); ruleCat != "" {
		return ruleCat, "needs"
	}
	lower := strings.ToLower(text)
	// Grocery/minimarket receipts often contain items like roti/susu/teh -> classify as Belanja Bulanan first.
	if strings.Contains(lower, "indomaret") || strings.Contains(lower, "alfamart") || strings.Contains(lower, "superindo") || strings.Contains(lower, "hypermart") || strings.Contains(lower, "transmart") || strings.Contains(lower, "alfamidi") {
		return "Belanja Bulanan", "needs"
	}
	for _, kw := range foodDrinkKeywords {
		if len(kw) <= 3 {
			re := regexp.MustCompile(`\b` + regexp.QuoteMeta(kw) + `\b`)
			if re.MatchString(lower) {
				return "Makan & Minum", "wants"
			}
			continue
		}
		if strings.Contains(lower, kw) {
			return "Makan & Minum", "wants"
		}
	}
	switch {
	case strings.Contains(lower, "spbu") || strings.Contains(lower, "pertamina") || strings.Contains(lower, "bensin") || strings.Contains(lower, "tol") || strings.Contains(lower, "ojol") || strings.Contains(lower, "transport") || strings.Contains(lower, "parkir") || strings.Contains(lower, "grab") || strings.Contains(lower, "gojek"):
		return "Transportasi", "needs"
	case strings.Contains(lower, "listrik") || strings.Contains(lower, "internet") || strings.Contains(lower, "indihome") || strings.Contains(lower, "pln") || strings.Contains(lower, "wifi") || strings.Contains(lower, "pdam") || strings.Contains(lower, "pulsa"):
		return "Tagihan Utilitas", "needs"
	case strings.Contains(lower, "obat") || strings.Contains(lower, "dokter") || strings.Contains(lower, "apotek") || strings.Contains(lower, "klinik") || strings.Contains(lower, "kesehatan") || strings.Contains(lower, "rs ") || strings.Contains(lower, "rumah sakit"):
		return "Kesehatan", "needs"
	case strings.Contains(lower, "popok") || strings.Contains(lower, "diapers") || strings.Contains(lower, "pampers") || strings.Contains(lower, "susu") || strings.Contains(lower, "bayi"):
		return "Kebutuhan Bayi", "needs"
	case strings.Contains(lower, "sekolah") || strings.Contains(lower, "spp") || strings.Contains(lower, "anak"):
		return "Anak & Sekolah", "needs"
	case strings.Contains(lower, "bahan"):
		return "Bahan Baku", "needs"
	case strings.Contains(lower, "nonton") || strings.Contains(lower, "bioskop") || strings.Contains(lower, "liburan") || strings.Contains(lower, "hiburan") || strings.Contains(lower, "mainan"):
		return "Hiburan Keluarga", "wants"
	case strings.Contains(lower, "tokopedia") || strings.Contains(lower, "shopee") || strings.Contains(lower, "lazada") || strings.Contains(lower, "blibli"):
		return "Belanja Online", "wants"
	default:
		return "Belanja Bulanan", "needs"
	}
}

func (s *ToolsService) AIChat(ctx context.Context, familyID, message string) (*AIChatResponse, error) {
	msg := strings.TrimSpace(message)
	lower := strings.ToLower(msg)
	dash, err := s.finance.ComputeDashboard(ctx, familyID, time.Now().Format("2006-01"))
	if err != nil {
		return nil, err
	}
	wallets, _ := s.store.ListWallets(ctx, familyID, false)

	// Informational queries
	if strings.Contains(lower, "uang bebas") || strings.Contains(lower, "saldo") || strings.Contains(lower, "ringkasan") || strings.Contains(lower, "laporan") || strings.Contains(lower, "berapa") {
		if parseIndonesianAmount(msg) == 0 {
			reply := fmt.Sprintf(
				"Ringkasan bulan %s:\n• Total saldo semua wallet: %s\n• Uang bebas aman dibelanjakan: %s\n• Pemasukan bulan ini: %s\n• Pengeluaran bulan ini: %s\n• Tagihan belum dibayar: %s",
				dash.Month,
				formatRupiahSimple(dash.TotalBalance),
				formatRupiahSimple(dash.FreeCash),
				formatRupiahSimple(dash.MonthlySummary.TotalIncome),
				formatRupiahSimple(dash.MonthlySummary.TotalExpense),
				formatRupiahSimple(dash.UnpaidBills),
			)
			return &AIChatResponse{Reply: reply, RequiresConfirmation: false}, nil
		}
	}

	// Upgrade transaction drafting to Gemini 2.5 Pro when available
	if s.voiceLLM != nil || s.geminiAPIKey != "" {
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
				Reply:                fmt.Sprintf("Saya menyiapkan draf %s sebesar %s (%s)%s. Periksa dulu lalu tekan Konfirmasi & Simpan ya — saya tidak pernah menyimpan otomatis.", tx.Type, formatRupiahSimple(tx.Amount), tx.Category, modelNote),
				DraftTransaction:     tx,
				RequiresConfirmation: true,
			}, nil
		}
	}

	// Attempt to draft a transaction (always RequiresConfirmation = true)
	amount := parseIndonesianAmount(msg)
	if amount > 0 && len(wallets) > 0 {
		txType := "expense"
		category := "Belanja Bulanan"
		alloc := "needs"
		if strings.Contains(lower, "transfer") || strings.Contains(lower, "pindah") || strings.Contains(lower, "sisih") || strings.Contains(lower, "top up") || strings.Contains(lower, "topup") {
			txType = "transfer"
			category = "Transfer"
			alloc = "savings"
		} else if strings.Contains(lower, "gaji") || strings.Contains(lower, "bonus") || strings.Contains(lower, "pemasukan") || strings.Contains(lower, "uang masuk") || strings.Contains(lower, "dana masuk") || strings.Contains(lower, "jual") || strings.Contains(lower, "omzet") || strings.Contains(lower, "terima") || strings.Contains(lower, "masuk") {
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
		toWallet := ""
		toWalletName := ""
		if txType == "transfer" && len(wallets) > 1 {
			if dstW != nil && dstW.ID != chosen.ID {
				toWallet = dstW.ID
				toWalletName = dstW.Name
			} else {
				for _, w := range wallets {
					if w.ID != chosen.ID {
						toWallet = w.ID
						toWalletName = w.Name
						break
					}
				}
			}
		}
		book := "keluarga"
		if strings.Contains(lower, "usaha") || strings.Contains(lower, "bahan") || strings.Contains(lower, "kue") || strings.Contains(lower, "jualan") || strings.Contains(lower, "omzet") {
			book = "usaha"
		}

		draft := &DraftTransaction{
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
			RequiresConfirmation: true,
		}
		return &AIChatResponse{
			Reply:                fmt.Sprintf("Saya menyiapkan draf %s sebesar %s (%s). Periksa dulu lalu tekan Konfirmasi & Simpan ya — saya tidak pernah menyimpan otomatis.", txType, formatRupiahSimple(amount), category),
			DraftTransaction:     draft,
			RequiresConfirmation: true,
		}, nil
	}

	if s.geminiAPIKey != "" {
		if reply, err := s.askGeminiFinancialQA(ctx, familyID, msg); err == nil && strings.TrimSpace(reply) != "" {
			return &AIChatResponse{
				Reply:                reply,
				RequiresConfirmation: false,
			}, nil
		}
	}

	return &AIChatResponse{
		Reply:                "Coba tulis seperti: \"beli kopi 45rb gopay\", \"gaji 10jt bca\", \"transfer 500rb bca ke tabungan\", tanya \"berapa uang bebas bulan ini?\", atau pakai tab \"Tempel Rekap WA\" untuk rekap panjang.",
		RequiresConfirmation: false,
	}, nil
}

var (
	currencyAmountRegex = regexp.MustCompile(`(?i)(?:rp\.?|idr)\s*([\d.,]+)`)
	plainNumberRegex    = regexp.MustCompile(`\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?`)
	isoDateRegex        = regexp.MustCompile(`\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b`)
	dmyDateRegex        = regexp.MustCompile(`\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b`)
	monthNameDateRegex  = regexp.MustCompile(`(?i)\b(0?[1-9]|[12]\d|3[01])\s+(jan|januari|january|feb|februari|february|mar|maret|march|apr|april|mei|may|jun|juni|june|jul|juli|july|agu|agustus|aug|august|sep|sept|september|okt|oktober|oct|october|nov|november|des|desember|dec|december)\s+(20\d{2})\b`)
	beneficiaryRegex    = regexp.MustCompile(`(?i)(?:nama\s+penerima|penerima|tujuan|merchant|bayar\s+ke|ke\s*:)\s*[:\-]?\s*(.+)`)
	walletStopWords     = map[string]bool{
		"kas": true, "harian": true, "keluarga": true, "bersama": true,
		"bank": true, "rekening": true, "dompet": true, "akun": true,
		"kue": true, "utama": true, "saldo": true,
	}
	idMonthMap = map[string]int{
		"jan": 1, "januari": 1, "january": 1,
		"feb": 2, "februari": 2, "february": 2,
		"mar": 3, "maret": 3, "march": 3,
		"apr": 4, "april": 4,
		"mei": 5, "may": 5,
		"jun": 6, "juni": 6, "june": 6,
		"jul": 7, "juli": 7, "july": 7,
		"agu": 8, "agustus": 8, "aug": 8, "august": 8,
		"sep": 9, "sept": 9, "september": 9,
		"okt": 10, "oktober": 10, "oct": 10, "october": 10,
		"nov": 11, "november": 11,
		"des": 12, "desember": 12, "dec": 12, "december": 12,
	}
	receiptAmountKeywords = []string{
		"total bayar", "total transaksi", "total pembayaran", "total",
		"nominal", "jumlah transfer", "jumlah", "amount", "subtotal",
		"pembayaran", "transfer",
	}
)

func parseMoneyToken(raw string) int64 {
	s := strings.TrimSpace(raw)
	s = strings.Trim(s, "., ")
	if s == "" {
		return 0
	}
	// Strip trailing decimal cents like ,00 or .00
	if len(s) > 3 && (s[len(s)-3] == ',' || s[len(s)-3] == '.') {
		tail := s[len(s)-2:]
		if tail[0] >= '0' && tail[0] <= '9' && tail[1] >= '0' && tail[1] <= '9' {
			s = s[:len(s)-3]
		}
	}
	digits := strings.ReplaceAll(strings.ReplaceAll(s, ".", ""), ",", "")
	if len(digits) == 0 || len(digits) >= 10 {
		return 0
	}
	val, err := strconv.ParseInt(digits, 10, 64)
	if err != nil || val < 100 || val > 1000000000 {
		return 0
	}
	return val
}

func stripDates(line string) string {
	s := isoDateRegex.ReplaceAllString(line, " ")
	s = dmyDateRegex.ReplaceAllString(s, " ")
	return monthNameDateRegex.ReplaceAllString(s, " ")
}

func extractReceiptAmount(text string) int64 {
	lines := strings.Split(text, "\n")
	// Priority 1: lines containing total/amount keywords
	for _, line := range lines {
		lower := strings.ToLower(line)
		hasKW := false
		for _, kw := range receiptAmountKeywords {
			if strings.Contains(lower, kw) {
				hasKW = true
				break
			}
		}
		if !hasKW {
			continue
		}
		cleaned := stripDates(line)
		if cm := currencyAmountRegex.FindStringSubmatch(cleaned); len(cm) >= 2 {
			if v := parseMoneyToken(cm[1]); v > 0 {
				return v
			}
		}
		matches := plainNumberRegex.FindAllString(cleaned, -1)
		for i := len(matches) - 1; i >= 0; i-- {
			if v := parseMoneyToken(matches[i]); v > 0 {
				return v
			}
		}
	}
	// Priority 2: explicit currency-prefixed amounts (Rp / IDR)
	for _, line := range lines {
		cleaned := stripDates(line)
		for _, cm := range currencyAmountRegex.FindAllStringSubmatch(cleaned, -1) {
			if len(cm) >= 2 {
				if v := parseMoneyToken(cm[1]); v > 0 {
					return v
				}
			}
		}
	}
	// Priority 3: Indonesian shorthand hint (e.g., "125rb", "1,5jt")
	cleanedAll := stripDates(text)
	if m := amountRegex.FindStringSubmatch(cleanedAll); len(m) >= 3 && strings.TrimSpace(m[2]) != "" {
		if v := parseIndonesianAmount(m[0]); v >= 100 && v <= 1000000000 {
			return v
		}
	}
	return 0
}

func extractReceiptDate(text string) string {
	if m := isoDateRegex.FindStringSubmatch(text); len(m) == 4 {
		y, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		d, _ := strconv.Atoi(m[3])
		if y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 {
			return fmt.Sprintf("%04d-%02d-%02d", y, mo, d)
		}
	}
	if m := dmyDateRegex.FindStringSubmatch(text); len(m) == 4 {
		d, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		y, _ := strconv.Atoi(m[3])
		if y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 {
			return fmt.Sprintf("%04d-%02d-%02d", y, mo, d)
		}
	}
	if m := monthNameDateRegex.FindStringSubmatch(text); len(m) == 4 {
		d, _ := strconv.Atoi(m[1])
		mo := idMonthMap[strings.ToLower(m[2])]
		y, _ := strconv.Atoi(m[3])
		if y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 {
			return fmt.Sprintf("%04d-%02d-%02d", y, mo, d)
		}
	}
	return time.Now().Format("2006-01-02")
}

func walletKeywords(w domain.Wallet) []string {
	words := strings.FieldsFunc(strings.ToLower(w.Name), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	})
	var out []string
	for _, wd := range words {
		if len(wd) < 3 || walletStopWords[wd] {
			continue
		}
		out = append(out, wd)
	}
	return out
}

func matchWalletInText(text string, wallets []domain.Wallet, excludeID string) *domain.Wallet {
	lower := strings.ToLower(text)
	for i := range wallets {
		w := &wallets[i]
		if w.ID == excludeID {
			continue
		}
		for _, kw := range walletKeywords(*w) {
			re := regexp.MustCompile(`\b` + regexp.QuoteMeta(kw) + `\b`)
			if re.MatchString(lower) {
				return w
			}
		}
	}
	return nil
}

func detectWallets(text string, wallets []domain.Wallet) (src, dst *domain.Wallet) {
	if len(wallets) == 0 {
		return nil, nil
	}
	lines := strings.Split(text, "\n")
	for _, line := range lines {
		ll := strings.ToLower(strings.TrimSpace(line))
		if ll == "" {
			continue
		}
		if strings.Contains(ll, "dari") || strings.Contains(ll, "sumber") || strings.Contains(ll, "from") {
			if src == nil {
				src = matchWalletInText(line, wallets, "")
			}
		} else if strings.Contains(ll, "top up") || strings.Contains(ll, "topup") || strings.HasPrefix(ll, "ke") || strings.Contains(ll, "tujuan") || strings.Contains(ll, "penerima") {
			if dst == nil {
				excl := ""
				if src != nil {
					excl = src.ID
				}
				dst = matchWalletInText(line, wallets, excl)
			}
		}
	}
	// Fallback scan in appearance order across text
	lower := strings.ToLower(text)
	type hit struct {
		pos int
		w   *domain.Wallet
	}
	var hits []hit
	seen := make(map[string]bool)
	for i := range wallets {
		w := &wallets[i]
		best := -1
		for _, kw := range walletKeywords(*w) {
			re := regexp.MustCompile(`\b` + regexp.QuoteMeta(kw) + `\b`)
			if loc := re.FindStringIndex(lower); loc != nil {
				if best == -1 || loc[0] < best {
					best = loc[0]
				}
			}
		}
		if best >= 0 && !seen[w.ID] {
			seen[w.ID] = true
			hits = append(hits, hit{pos: best, w: w})
		}
	}
	// Sort hits by position (simple insertion sort for small wallet lists)
	for i := 1; i < len(hits); i++ {
		for j := i; j > 0 && hits[j].pos < hits[j-1].pos; j-- {
			hits[j], hits[j-1] = hits[j-1], hits[j]
		}
	}
	for _, h := range hits {
		if src == nil && (dst == nil || dst.ID != h.w.ID) {
			src = h.w
		} else if dst == nil && (src == nil || src.ID != h.w.ID) {
			dst = h.w
		}
	}
	if src == nil && dst != nil {
		src, dst = dst, nil
	}
	if src == nil {
		src = &wallets[0]
	}
	return src, dst
}

func extractBeneficiary(text string) string {
	for _, line := range strings.Split(text, "\n") {
		if m := beneficiaryRegex.FindStringSubmatch(strings.TrimSpace(line)); len(m) >= 2 {
			val := strings.TrimSpace(strings.Trim(m[1], ":- "))
			if len(val) >= 2 && len(val) <= 60 {
				return val
			}
		}
	}
	return ""
}

func trimSnippet(text string, maxLen int) string {
	s := strings.Join(strings.Fields(text), " ")
	if len(s) > maxLen {
		return s[:maxLen] + "..."
	}
	return s
}

func (s *ToolsService) parseReceiptWithGemini(ctx context.Context, in ReceiptInput, wallets []domain.Wallet, rules map[string]string) (*DraftTransaction, error) {
	if s.geminiAPIKey == "" || len(in.ImageBytes) == 0 {
		return nil, fmt.Errorf("gemini vision tidak aktif")
	}
	mime := strings.TrimSpace(in.MimeType)
	if mime == "" {
		mime = "image/jpeg"
	}
	walletNames := make([]string, 0, len(wallets))
	for _, w := range wallets {
		walletNames = append(walletNames, w.Name)
	}
	ruleLines := make([]string, 0, len(rules))
	for k, v := range rules {
		ruleLines = append(ruleLines, fmt.Sprintf("- \"%s\" => \"%s\"", k, v))
	}
	rulesBlock := "Belum ada aturan khusus."
	if len(ruleLines) > 0 {
		rulesBlock = strings.Join(ruleLines, "\n")
	}

	prompt := fmt.Sprintf(
		"Kamu adalah asisten pencatatan keuangan keluarga Indonesia yang sangat teliti.\n"+
			"Ekstrak transaksi dari foto struk belanja kertas atau screenshot bukti transfer m-banking Indonesia ini.\n\n"+
			"ATURAN WAJIB:\n"+
			"1. Pilih TOTAL AKHIR yang benar-benar dibayar/ditransfer (BUKAN subtotal sebelum diskon, BUKAN uang tunai/kembalian, BUKAN saldo akhir).\n"+
			"2. Koma (,) dan titik (.) pada angka Indonesia adalah pemisah ribuan. Kembalikan amount dan price sebagai integer rupiah tanpa desimal.\n"+
			"3. Jangan mengarang nominal atau tanggal. Jika tidak terbaca, isi amount: 0 dan date: \"\".\n"+
			"4. Ekstrak daftar item belanja jika terlihat di struk (name, qty, price) ke array items. Jika screenshot transfer bank, isi items: [].\n"+
			"5. Daftar wallet keluarga yang tersedia: %s.\n"+
			"6. Ikuti koreksi kategori yang sudah dipelajari dari user berikut:\n%s\n"+
			"7. Isi confidence ('high'|'medium'|'low') dan reasoning singkat 1 kalimat Bahasa Indonesia menjelaskan angka mana yang dipilih sebagai total.",
		strings.Join(walletNames, ", "),
		rulesBlock,
	)
	if strings.TrimSpace(in.TextHint) != "" {
		prompt += "\nPetunjuk tambahan dari pengguna: " + in.TextHint
	}

	schema := map[string]any{
		"type": "OBJECT",
		"properties": map[string]any{
			"type":            map[string]any{"type": "STRING", "enum": []string{"expense", "income", "transfer"}},
			"book":            map[string]any{"type": "STRING", "enum": []string{"keluarga", "usaha"}},
			"amount":          map[string]any{"type": "INTEGER"},
			"date":            map[string]any{"type": "STRING"},
			"merchant":        map[string]any{"type": "STRING"},
			"category":        map[string]any{"type": "STRING"},
			"allocationGroup": map[string]any{"type": "STRING", "enum": []string{"needs", "wants", "savings"}},
			"walletHint":      map[string]any{"type": "STRING"},
			"toWalletHint":    map[string]any{"type": "STRING"},
			"note":            map[string]any{"type": "STRING"},
			"confidence":      map[string]any{"type": "STRING", "enum": []string{"high", "medium", "low"}},
			"reasoning":       map[string]any{"type": "STRING"},
			"items": map[string]any{
				"type": "ARRAY",
				"items": map[string]any{
					"type": "OBJECT",
					"properties": map[string]any{
						"name":  map[string]any{"type": "STRING"},
						"qty":   map[string]any{"type": "INTEGER"},
						"price": map[string]any{"type": "INTEGER"},
					},
					"required": []string{"name", "qty", "price"},
				},
			},
		},
		"required": []string{"type", "book", "amount", "date", "merchant", "category", "allocationGroup", "walletHint", "toWalletHint", "note", "confidence", "reasoning", "items"},
	}

	reqBody := map[string]any{
		"contents": []map[string]any{
			{
				"parts": []map[string]any{
					{"text": prompt},
					{
						"inline_data": map[string]any{
							"mime_type": mime,
							"data":      base64.StdEncoding.EncodeToString(in.ImageBytes),
						},
					},
				},
			},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"responseSchema":   schema,
			"temperature":      0.1,
		},
	}
	rawReq, err := json.Marshal(reqBody)
	if err != nil {
		return nil, err
	}

	modelsToTry := s.geminiModelsToTry()

	var (
		body      []byte
		usedModel string
		lastErr   error
	)
	for _, model := range modelsToTry {
		gCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		endpoint := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent", model)
		httpReq, err := http.NewRequestWithContext(gCtx, http.MethodPost, endpoint, bytes.NewReader(rawReq))
		if err != nil {
			cancel()
			return nil, err
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("x-goog-api-key", s.geminiAPIKey)

		resp, err := http.DefaultClient.Do(httpReq)
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		respBody, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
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
			return nil, fmt.Errorf("gemini %s status %d", model, resp.StatusCode)
		}
		body = respBody
		usedModel = model
		break
	}
	if len(body) == 0 {
		if lastErr != nil {
			return nil, lastErr
		}
		return nil, fmt.Errorf("gemini vision tidak mengembalikan respons")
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
		return nil, fmt.Errorf("gemini tidak mengembalikan hasil")
	}
	jsonText := strings.TrimSpace(gResp.Candidates[0].Content.Parts[0].Text)
	jsonText = strings.TrimPrefix(jsonText, "```json")
	jsonText = strings.TrimPrefix(jsonText, "```")
	jsonText = strings.TrimSuffix(jsonText, "```")
	jsonText = strings.TrimSpace(jsonText)

	var parsed struct {
		Type            string            `json:"type"`
		Book            string            `json:"book"`
		Amount          int64             `json:"amount"`
		Date            string            `json:"date"`
		Merchant        string            `json:"merchant"`
		Category        string            `json:"category"`
		AllocationGroup string            `json:"allocationGroup"`
		WalletHint      string            `json:"walletHint"`
		ToWalletHint    string            `json:"toWalletHint"`
		Note            string            `json:"note"`
		Confidence      string            `json:"confidence"`
		Reasoning       string            `json:"reasoning"`
		Items           []ReceiptLineItem `json:"items"`
	}
	if err := json.Unmarshal([]byte(jsonText), &parsed); err != nil {
		return nil, err
	}

	txType := parsed.Type
	if txType != "expense" && txType != "income" && txType != "transfer" {
		txType = "expense"
	}
	book := parsed.Book
	if book != "usaha" {
		book = "keluarga"
	}
	alloc := parsed.AllocationGroup
	if alloc != "needs" && alloc != "wants" && alloc != "savings" {
		if txType == "transfer" {
			alloc = "savings"
		} else {
			alloc = "needs"
		}
	}
	date := strings.TrimSpace(parsed.Date)
	if !isoDateRegex.MatchString(date) {
		date = time.Now().Format("2006-01-02")
	}

	var src, dst *domain.Wallet
	if len(wallets) > 0 {
		if parsed.WalletHint != "" {
			src = matchWalletInText(parsed.WalletHint, wallets, "")
		}
		if src == nil {
			src = &wallets[0]
		}
		if txType == "transfer" && parsed.ToWalletHint != "" {
			dst = matchWalletInText(parsed.ToWalletHint, wallets, src.ID)
		}
		if txType == "transfer" && dst == nil {
			txType = "expense"
		}
	}

	walletID, walletName, toWalletID, toWalletName := "", "", "", ""
	if src != nil {
		walletID, walletName = src.ID, src.Name
	}
	if dst != nil {
		toWalletID, toWalletName = dst.ID, dst.Name
	}
	cat := strings.TrimSpace(parsed.Category)
	if cat == "" {
		if txType == "transfer" {
			cat = "Transfer"
		} else if txType == "income" {
			cat = "Pemasukan Lainnya"
		} else {
			cat = "Belanja Bulanan"
		}
	}
	itemNames := make([]string, 0, len(parsed.Items))
	for _, it := range parsed.Items {
		itemNames = append(itemNames, it.Name)
	}
	if _, ruleCat := matchCategoryRule(rules, parsed.Merchant+" "+parsed.Note+" "+strings.Join(itemNames, " ")); ruleCat != "" {
		cat = ruleCat
	}
	note := strings.TrimSpace(parsed.Note)
	if note == "" {
		note = strings.TrimSpace(parsed.Merchant)
	}
	if note == "" && in.Filename != "" {
		note = "Struk: " + in.Filename
	}
	conf := strings.ToLower(strings.TrimSpace(parsed.Confidence))
	if conf != "high" && conf != "medium" && conf != "low" {
		conf = "medium"
	}

	return &DraftTransaction{
		Type:                 txType,
		Book:                 book,
		WalletID:             walletID,
		WalletName:           walletName,
		ToWalletID:           toWalletID,
		ToWalletName:         toWalletName,
		Category:             cat,
		AllocationGroup:      alloc,
		Amount:               parsed.Amount,
		Note:                 note,
		Date:                 date,
		Merchant:             strings.TrimSpace(parsed.Merchant),
		Items:                parsed.Items,
		ExtractionSource:     "gemini",
		ExtractionModel:      usedModel,
		Confidence:           conf,
		Reasoning:            strings.TrimSpace(parsed.Reasoning),
		RawText:              trimSnippet(in.NoteFromHintOrText(note), 240),
		RequiresConfirmation: true,
	}, nil
}

func (in ReceiptInput) NoteFromHintOrText(fallback string) string {
	if strings.TrimSpace(in.TextHint) != "" {
		return in.TextHint
	}
	if strings.TrimSpace(in.OCRText) != "" {
		return in.OCRText
	}
	return fallback
}

func (s *ToolsService) ParseReceipt(ctx context.Context, familyID string, in ReceiptInput) (*DraftTransaction, error) {
	wallets, err := s.store.ListWallets(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	var rules map[string]string
	if fam, ferr := s.store.GetFamily(ctx, familyID); ferr == nil && fam != nil {
		rules = fam.CategoryRules
	}

	// 1. Prefer Gemini Pro Vision API (or injected test mock) when image bytes are present.
	if s.receiptLLM != nil && len(in.ImageBytes) > 0 {
		if draft, err := s.receiptLLM(ctx, in, wallets, rules); err == nil && draft != nil {
			itemNames := make([]string, 0, len(draft.Items))
			for _, it := range draft.Items {
				itemNames = append(itemNames, it.Name)
			}
			if _, ruleCat := matchCategoryRule(rules, draft.Merchant+" "+draft.Note+" "+strings.Join(itemNames, " ")); ruleCat != "" {
				draft.Category = ruleCat
			}
			draft.RequiresConfirmation = true
			return draft, nil
		}
	} else if s.geminiAPIKey != "" && len(in.ImageBytes) > 0 {
		if draft, err := s.parseReceiptWithGemini(ctx, in, wallets, rules); err == nil {
			return draft, nil
		}
	}

	// 2. Local smart Indonesian m-banking & receipt text parser.
	ocrText := strings.TrimSpace(in.OCRText)
	hintText := strings.TrimSpace(in.TextHint)
	combinedParts := make([]string, 0, 3)
	if ocrText != "" {
		combinedParts = append(combinedParts, ocrText)
	}
	if hintText != "" {
		combinedParts = append(combinedParts, hintText)
	}
	if strings.TrimSpace(in.Filename) != "" {
		combinedParts = append(combinedParts, in.Filename)
	}
	combined := strings.Join(combinedParts, "\n")
	lower := strings.ToLower(combined)

	amount := int64(0)
	source := "fallback"
	if ocrText != "" {
		if v := extractReceiptAmount(ocrText); v > 0 {
			amount = v
			source = "ocr"
		}
	}
	if amount == 0 && hintText != "" {
		if v := extractReceiptAmount(hintText); v > 0 {
			amount = v
			source = "hint"
		}
	}
	if amount == 0 && strings.TrimSpace(in.Filename) != "" {
		if v := extractReceiptAmount(in.Filename); v > 0 {
			amount = v
			source = "hint"
		}
	}

	date := extractReceiptDate(combined)
	srcWallet, dstWallet := detectWallets(combined, wallets)

	txType := "expense"
	isIncoming := strings.Contains(lower, "dana masuk") ||
		strings.Contains(lower, "uang masuk") ||
		strings.Contains(lower, "transfer masuk") ||
		strings.Contains(lower, "kredit") ||
		strings.Contains(lower, "pembayaran diterima")
	isTransferKW := strings.Contains(lower, "transfer berhasil") ||
		strings.Contains(lower, "bukti transfer") ||
		strings.Contains(lower, "m-transfer") ||
		strings.Contains(lower, "bi-fast") ||
		strings.Contains(lower, "pindah dana") ||
		strings.Contains(lower, "top up") ||
		strings.Contains(lower, "topup")

	if isIncoming {
		txType = "income"
		dstWallet = nil
	} else if isTransferKW && srcWallet != nil && dstWallet != nil && srcWallet.ID != dstWallet.ID {
		txType = "transfer"
	} else {
		dstWallet = nil
	}

	category := "Belanja Bulanan"
	alloc := "needs"
	switch txType {
	case "transfer":
		category = "Transfer"
		alloc = "savings"
	case "income":
		category = "Pemasukan Lainnya"
		alloc = "needs"
	default:
		category, alloc = AutoCategorizeExpense(combined, rules)
	}

	note := "Hasil scan struk"
	if ben := extractBeneficiary(combined); ben != "" {
		note = ben
	} else if hintText != "" {
		note = trimSnippet(hintText, 80)
	} else if in.Filename != "" {
		note = fmt.Sprintf("Struk: %s", in.Filename)
	}

	walletID, walletName, toWalletID, toWalletName := "", "", "", ""
	if srcWallet != nil {
		walletID, walletName = srcWallet.ID, srcWallet.Name
	}
	if dstWallet != nil {
		toWalletID, toWalletName = dstWallet.ID, dstWallet.Name
	}

	return &DraftTransaction{
		Type:                 txType,
		Book:                 "keluarga",
		WalletID:             walletID,
		WalletName:           walletName,
		ToWalletID:           toWalletID,
		ToWalletName:         toWalletName,
		Category:             category,
		AllocationGroup:      alloc,
		Amount:               amount,
		Note:                 note,
		Date:                 date,
		ExtractionSource:     source,
		RawText:              trimSnippet(ocrText, 240),
		RequiresConfirmation: true,
	}, nil
}

func (s *ToolsService) ExportTransactionsCSV(ctx context.Context, familyID string) ([]byte, error) {
	txs, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"Tanggal", "Tipe", "Buku", "Wallet", "Kategori", "Alokasi", "NominalIDR", "Catatan", "Oleh"})
	for _, tx := range txs {
		_ = w.Write([]string{
			tx.Date, tx.Type, tx.Book, tx.WalletName, tx.Category,
			tx.AllocationGroup, strconv.FormatInt(tx.AmountIDR, 10), tx.Note, tx.CreatedByName,
		})
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func (s *ToolsService) ExportTransactionsExcel(ctx context.Context, familyID string) ([]byte, error) {
	txs, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	wallets, _ := s.store.ListWallets(ctx, familyID, false)
	budgets, _ := s.store.ListBudgets(ctx, familyID, false)

	f := excelize.NewFile()
	defer func() { _ = f.Close() }()

	sheet := "Transaksi"
	f.SetSheetName("Sheet1", sheet)
	headers := []string{"Tanggal", "Tipe", "Buku", "Wallet", "Kategori", "Alokasi", "Nominal (IDR)", "Catatan", "Oleh"}
	for i, h := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		_ = f.SetCellValue(sheet, cell, h)
	}
	for r, tx := range txs {
		row := r + 2
		_ = f.SetCellValue(sheet, fmt.Sprintf("A%d", row), tx.Date)
		_ = f.SetCellValue(sheet, fmt.Sprintf("B%d", row), tx.Type)
		_ = f.SetCellValue(sheet, fmt.Sprintf("C%d", row), tx.Book)
		_ = f.SetCellValue(sheet, fmt.Sprintf("D%d", row), tx.WalletName)
		_ = f.SetCellValue(sheet, fmt.Sprintf("E%d", row), tx.Category)
		_ = f.SetCellValue(sheet, fmt.Sprintf("F%d", row), tx.AllocationGroup)
		_ = f.SetCellValue(sheet, fmt.Sprintf("G%d", row), tx.AmountIDR)
		_ = f.SetCellValue(sheet, fmt.Sprintf("H%d", row), tx.Note)
		_ = f.SetCellValue(sheet, fmt.Sprintf("I%d", row), tx.CreatedByName)
	}

	wSheet := "Wallet"
	_, _ = f.NewSheet(wSheet)
	_ = f.SetCellValue(wSheet, "A1", "Nama Wallet")
	_ = f.SetCellValue(wSheet, "B1", "Tipe")
	_ = f.SetCellValue(wSheet, "C1", "Buku")
	_ = f.SetCellValue(wSheet, "D1", "Mata Uang")
	_ = f.SetCellValue(wSheet, "E1", "Saldo (IDR)")
	for r, wl := range wallets {
		row := r + 2
		_ = f.SetCellValue(wSheet, fmt.Sprintf("A%d", row), wl.Name)
		_ = f.SetCellValue(wSheet, fmt.Sprintf("B%d", row), wl.Type)
		_ = f.SetCellValue(wSheet, fmt.Sprintf("C%d", row), wl.Book)
		_ = f.SetCellValue(wSheet, fmt.Sprintf("D%d", row), wl.Currency)
		_ = f.SetCellValue(wSheet, fmt.Sprintf("E%d", row), wl.BalanceIDR)
	}

	bSheet := "Anggaran"
	_, _ = f.NewSheet(bSheet)
	_ = f.SetCellValue(bSheet, "A1", "Bulan")
	_ = f.SetCellValue(bSheet, "B1", "Kategori")
	_ = f.SetCellValue(bSheet, "C1", "Kelompok")
	_ = f.SetCellValue(bSheet, "D1", "Batas (IDR)")
	for r, bg := range budgets {
		row := r + 2
		_ = f.SetCellValue(bSheet, fmt.Sprintf("A%d", row), bg.Month)
		_ = f.SetCellValue(bSheet, fmt.Sprintf("B%d", row), bg.Category)
		_ = f.SetCellValue(bSheet, fmt.Sprintf("C%d", row), bg.AllocationGroup)
		_ = f.SetCellValue(bSheet, fmt.Sprintf("D%d", row), bg.LimitAmount)
	}

	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func (s *ToolsService) ImportTransactions(ctx context.Context, familyID, filename string, data []byte, actor *domain.Member) (imported int, skipped int, errs []string) {
	wallets, err := s.store.ListWallets(ctx, familyID, false)
	if err != nil || len(wallets) == 0 {
		return 0, 0, []string{"tidak ada wallet aktif untuk menampung data impor"}
	}
	defaultWalletID := wallets[0].ID

	var rows [][]string
	if strings.HasSuffix(strings.ToLower(filename), ".xlsx") {
		f, err := excelize.OpenReader(bytes.NewReader(data))
		if err != nil {
			return 0, 0, []string{"gagal membaca file Excel: " + err.Error()}
		}
		defer func() { _ = f.Close() }()
		sheet := f.GetSheetName(0)
		rows, err = f.GetRows(sheet)
		if err != nil {
			return 0, 0, []string{"gagal membaca baris Excel: " + err.Error()}
		}
	} else {
		r := csv.NewReader(bytes.NewReader(data))
		for {
			rec, err := r.Read()
			if err == io.EOF {
				break
			}
			if err != nil {
				return 0, 0, []string{"gagal membaca file CSV: " + err.Error()}
			}
			rows = append(rows, rec)
		}
	}

	for i, row := range rows {
		if i == 0 && len(row) > 0 && strings.Contains(strings.ToLower(row[0]), "tanggal") {
			continue
		}
		if len(row) < 5 {
			skipped++
			continue
		}
		date := strings.TrimSpace(row[0])
		txType := strings.ToLower(strings.TrimSpace(row[1]))
		if txType != "income" && txType != "expense" {
			txType = "expense"
		}
		book := "keluarga"
		if strings.ToLower(strings.TrimSpace(row[2])) == "usaha" {
			book = "usaha"
		}
		cat := strings.TrimSpace(row[4])
		if cat == "" {
			cat = "Impor"
		}
		amtCol := 6
		if len(row) <= 6 {
			amtCol = 3
		}
		amtClean := strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(row[amtCol]), ".", ""), ",", "")
		amt, err := strconv.ParseInt(amtClean, 10, 64)
		if err != nil || amt <= 0 {
			skipped++
			errs = append(errs, fmt.Sprintf("baris %d: nominal tidak valid (%s)", i+1, row[amtCol]))
			continue
		}
		note := "Impor " + filename
		if len(row) > 7 && strings.TrimSpace(row[7]) != "" {
			note = strings.TrimSpace(row[7])
		}
		tx := &domain.Transaction{
			Type:     txType,
			Book:     book,
			WalletID: defaultWalletID,
			Category: cat,
			Amount:   amt,
			Note:     note,
			Date:     date,
		}
		if _, _, err := s.finance.CreateTransaction(ctx, familyID, tx, actor); err != nil {
			skipped++
			errs = append(errs, fmt.Sprintf("baris %d: %s", i+1, err.Error()))
			continue
		}
		imported++
	}
	return imported, skipped, errs
}

func (s *ToolsService) ExportCalendarICS(ctx context.Context, familyID string) (string, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return "", err
	}
	events, err := s.store.ListEvents(ctx, familyID, false)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString("BEGIN:VCALENDAR\r\n")
	b.WriteString("VERSION:2.0\r\n")
	b.WriteString(fmt.Sprintf("PRODID:-//AyFa//%s//ID\r\n", fam.Name))
	b.WriteString("CALSCALE:GREGORIAN\r\n")
	b.WriteString(fmt.Sprintf("X-WR-CALNAME:%s\r\n", fam.Name))
	for _, e := range events {
		dtStart := strings.ReplaceAll(strings.ReplaceAll(e.StartAt, "-", ""), ":", "")
		if len(dtStart) == 8 {
			dtStart += "T090000"
		} else if len(dtStart) == 13 {
			dtStart += "00"
		}
		dtEnd := strings.ReplaceAll(strings.ReplaceAll(e.EndAt, "-", ""), ":", "")
		if dtEnd == "" {
			dtEnd = dtStart
		} else if len(dtEnd) == 13 {
			dtEnd += "00"
		}
		b.WriteString("BEGIN:VEVENT\r\n")
		b.WriteString(fmt.Sprintf("UID:%s@ayfa.app\r\n", e.ID))
		b.WriteString(fmt.Sprintf("DTSTAMP:%sZ\r\n", time.Now().UTC().Format("20060102T150405")))
		b.WriteString(fmt.Sprintf("DTSTART:%s\r\n", dtStart))
		b.WriteString(fmt.Sprintf("DTEND:%s\r\n", dtEnd))
		b.WriteString(fmt.Sprintf("SUMMARY:%s\r\n", e.Title))
		if e.Location != "" {
			b.WriteString(fmt.Sprintf("LOCATION:%s\r\n", e.Location))
		}
		if e.Description != "" {
			b.WriteString(fmt.Sprintf("DESCRIPTION:%s\r\n", strings.ReplaceAll(e.Description, "\n", "\\n")))
		}
		b.WriteString("END:VEVENT\r\n")
	}
	b.WriteString("END:VCALENDAR\r\n")
	return b.String(), nil
}

func (s *ToolsService) GoogleSheetsPayload(ctx context.Context, familyID string) (map[string]any, error) {
	txs, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	rows := make([][]any, 0, len(txs)+1)
	rows = append(rows, []any{"Tanggal", "Tipe", "Buku", "Wallet", "Kategori", "NominalIDR", "Catatan", "Oleh"})
	var tsv strings.Builder
	tsv.WriteString("Tanggal\tTipe\tBuku\tWallet\tKategori\tNominalIDR\tCatatan\tOleh\n")
	for _, tx := range txs {
		rows = append(rows, []any{tx.Date, tx.Type, tx.Book, tx.WalletName, tx.Category, tx.AmountIDR, tx.Note, tx.CreatedByName})
		tsv.WriteString(fmt.Sprintf("%s\t%s\t%s\t%s\t%s\t%d\t%s\t%s\n", tx.Date, tx.Type, tx.Book, tx.WalletName, tx.Category, tx.AmountIDR, tx.Note, tx.CreatedByName))
	}
	return map[string]any{
		"sheetName": "AyFa_Transaksi",
		"rowCount":  len(txs),
		"values":    rows,
		"tsv":       tsv.String(),
		"guide":     "Salin TSV lalu tempel langsung ke Google Sheets, atau hubungkan Apps Script Webhook dengan payload JSON 'values'.",
	}, nil
}

// GlobalSearch searches family modules ONLY. Private user data is strictly excluded.
func (s *ToolsService) GlobalSearch(ctx context.Context, familyID, query string) ([]domain.SearchResult, error) {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return []domain.SearchResult{}, nil
	}
	out := make([]domain.SearchResult, 0)

	if txs, err := s.store.ListTransactions(ctx, familyID, false); err == nil {
		for _, tx := range txs {
			if strings.Contains(strings.ToLower(tx.Category+" "+tx.Note+" "+tx.WalletName), q) {
				out = append(out, domain.SearchResult{Kind: "Transaksi", ID: tx.ID, Title: tx.Category, Subtitle: tx.Note, Amount: tx.AmountIDR, Route: "/keuangan"})
			}
		}
	}
	if bills, err := s.store.ListBills(ctx, familyID, false); err == nil {
		for _, b := range bills {
			if strings.Contains(strings.ToLower(b.Name+" "+b.Category), q) {
				out = append(out, domain.SearchResult{Kind: "Tagihan", ID: b.ID, Title: b.Name, Subtitle: "Jatuh tempo tgl " + strconv.Itoa(b.DueDay), Amount: b.Amount, Route: "/keuangan?tab=tagihan"})
			}
		}
	}
	if goals, err := s.store.ListGoals(ctx, familyID, false); err == nil {
		for _, g := range goals {
			if strings.Contains(strings.ToLower(g.Name+" "+g.Kind), q) {
				out = append(out, domain.SearchResult{Kind: "Goal", ID: g.ID, Title: g.Name, Subtitle: g.Kind, Amount: g.TargetAmount, Route: "/goal"})
			}
		}
	}
	if events, err := s.store.ListEvents(ctx, familyID, false); err == nil {
		for _, e := range events {
			if strings.Contains(strings.ToLower(e.Title+" "+e.Description+" "+e.Location), q) {
				out = append(out, domain.SearchResult{Kind: "Agenda", ID: e.ID, Title: e.Title, Subtitle: e.StartAt, Amount: e.BudgetAmount, Route: "/kalender"})
			}
		}
	}
	if tasks, err := s.store.ListTasks(ctx, familyID, false); err == nil {
		for _, t := range tasks {
			if strings.Contains(strings.ToLower(t.Title), q) {
				out = append(out, domain.SearchResult{Kind: "To-Do", ID: t.ID, Title: t.Title, Subtitle: t.AssigneeName, Route: "/kalender?tab=todo"})
			}
		}
	}
	if vehicles, err := s.store.ListVehicles(ctx, familyID, false); err == nil {
		for _, v := range vehicles {
			if strings.Contains(strings.ToLower(v.Name+" "+v.PlateNumber), q) {
				out = append(out, domain.SearchResult{Kind: "Kendaraan", ID: v.ID, Title: v.Name, Subtitle: v.PlateNumber, Route: "/maintenance"})
			}
		}
	}
	if homes, err := s.store.ListHomeAssets(ctx, familyID, false); err == nil {
		for _, h := range homes {
			if strings.Contains(strings.ToLower(h.Name+" "+h.Note), q) {
				out = append(out, domain.SearchResult{Kind: "Aset Rumah", ID: h.ID, Title: h.Name, Subtitle: h.Category, Route: "/maintenance?tab=rumah"})
			}
		}
	}
	if journals, err := s.store.ListJournals(ctx, familyID, false); err == nil {
		for _, j := range journals {
			if strings.Contains(strings.ToLower(j.Title+" "+j.Content), q) {
				out = append(out, domain.SearchResult{Kind: "Jurnal", ID: j.ID, Title: j.Title, Subtitle: j.Date, Route: "/berdua?tab=jurnal"})
			}
		}
	}
	if len(out) > 30 {
		out = out[:30]
	}
	return out, nil
}
