package service

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type ToolsService struct {
	store   repository.Store
	finance *FinanceService
}

func NewToolsService(store repository.Store, finance *FinanceService) *ToolsService {
	return &ToolsService{store: store, finance: finance}
}

type DraftTransaction struct {
	Type                 string `json:"type"`
	Book                 string `json:"book"`
	WalletID             string `json:"walletId"`
	WalletName           string `json:"walletName,omitempty"`
	ToWalletID           string `json:"toWalletId,omitempty"`
	Category             string `json:"category"`
	AllocationGroup      string `json:"allocationGroup"`
	Amount               int64  `json:"amount"`
	Note                 string `json:"note"`
	Date                 string `json:"date"`
	RequiresConfirmation bool   `json:"requiresConfirmation"`
}

type AIChatResponse struct {
	Reply                string            `json:"reply"`
	DraftTransaction     *DraftTransaction `json:"draftTransaction,omitempty"`
	RequiresConfirmation bool              `json:"requiresConfirmation"`
}

var amountRegex = regexp.MustCompile(`(?i)(?:rp\.?\s*)?(\d+(?:[.,]\d{3})*(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)?`)

func parseIndonesianAmount(text string) int64 {
	m := amountRegex.FindStringSubmatch(text)
	if len(m) < 2 {
		return 0
	}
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
		clean := strings.ReplaceAll(strings.ReplaceAll(numStr, ".", ""), ",", "")
		whole, _ := strconv.ParseInt(clean, 10, 64)
		return whole * 1000
	}
	clean := strings.ReplaceAll(strings.ReplaceAll(numStr, ".", ""), ",", "")
	val, _ := strconv.ParseInt(clean, 10, 64)
	return val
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

	// Attempt to draft a transaction (always RequiresConfirmation = true)
	amount := parseIndonesianAmount(msg)
	if amount > 0 && len(wallets) > 0 {
		txType := "expense"
		category := "Belanja & Kebutuhan"
		alloc := "needs"
		if strings.Contains(lower, "gaji") || strings.Contains(lower, "bonus") || strings.Contains(lower, "pemasukan") || strings.Contains(lower, "jual") || strings.Contains(lower, "omzet") || strings.Contains(lower, "terima") {
			txType = "income"
			category = "Pemasukan"
		} else if strings.Contains(lower, "transfer") || strings.Contains(lower, "pindah") || strings.Contains(lower, "sisih") {
			txType = "transfer"
			category = "Transfer"
			alloc = "savings"
		} else if strings.Contains(lower, "kopi") || strings.Contains(lower, "makan") || strings.Contains(lower, "nongkrong") || strings.Contains(lower, "resto") {
			category = "Makan & Kopi"
			alloc = "wants"
		} else if strings.Contains(lower, "bensin") || strings.Contains(lower, "tol") || strings.Contains(lower, "ojol") || strings.Contains(lower, "transport") {
			category = "Transportasi"
		} else if strings.Contains(lower, "listrik") || strings.Contains(lower, "internet") || strings.Contains(lower, "pln") || strings.Contains(lower, "wifi") {
			category = "Tagihan Utilitas"
		}

		chosen := wallets[0]
		toWallet := ""
		for _, w := range wallets {
			wn := strings.ToLower(w.Name)
			if strings.Contains(lower, "gopay") && strings.Contains(wn, "gopay") {
				chosen = w
				break
			}
			if strings.Contains(lower, "bca") && strings.Contains(wn, "bca") {
				chosen = w
				break
			}
			if strings.Contains(lower, "usaha") && strings.Contains(wn, "usaha") {
				chosen = w
				break
			}
			if strings.Contains(lower, "tabungan") && strings.Contains(wn, "tabungan") {
				chosen = w
				break
			}
		}
		if txType == "transfer" && len(wallets) > 1 {
			for _, w := range wallets {
				if w.ID != chosen.ID {
					toWallet = w.ID
					break
				}
			}
		}
		book := "keluarga"
		if strings.Contains(lower, "usaha") || strings.Contains(lower, "bahan") || strings.Contains(lower, "kue") {
			book = "usaha"
		}

		draft := &DraftTransaction{
			Type:                 txType,
			Book:                 book,
			WalletID:             chosen.ID,
			WalletName:           chosen.Name,
			ToWalletID:           toWallet,
			Category:             category,
			AllocationGroup:      alloc,
			Amount:               amount,
			Note:                 msg,
			Date:                 time.Now().Format("2006-01-02"),
			RequiresConfirmation: true,
		}
		return &AIChatResponse{
			Reply:                fmt.Sprintf("Saya menyiapkan draf %s sebesar %s (%s). Periksa dulu lalu tekan Konfirmasi & Simpan ya — saya tidak pernah menyimpan otomatis.", txType, formatRupiahSimple(amount), category),
			DraftTransaction:     draft,
			RequiresConfirmation: true,
		}, nil
	}

	return &AIChatResponse{
		Reply:                "Coba tulis seperti: \"beli kopi 45rb gopay\", \"gaji 10jt bca\", \"transfer 500rb bca ke tabungan\", atau tanya \"berapa uang bebas bulan ini?\".",
		RequiresConfirmation: false,
	}, nil
}

func (s *ToolsService) ParseReceipt(ctx context.Context, familyID, filename, textHint string) (*DraftTransaction, error) {
	wallets, err := s.store.ListWallets(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	walletID, walletName := "", ""
	if len(wallets) > 0 {
		walletID = wallets[0].ID
		walletName = wallets[0].Name
	}

	source := strings.TrimSpace(textHint)
	if source == "" {
		source = filename
	}
	amount := parseIndonesianAmount(source)
	if amount <= 0 {
		amount = 87500 // placeholder estimasi yang WAJIB dikonfirmasi user
	}

	lower := strings.ToLower(source)
	category := "Belanja Bulanan"
	alloc := "needs"
	note := "Hasil scan struk"
	if filename != "" {
		note = fmt.Sprintf("Struk: %s", filename)
	}
	if strings.Contains(lower, "kopi") || strings.Contains(lower, "cafe") || strings.Contains(lower, "resto") || strings.Contains(lower, "warung") {
		category = "Makan & Kopi"
		alloc = "wants"
	} else if strings.Contains(lower, "spbu") || strings.Contains(lower, "pertamina") || strings.Contains(lower, "bensin") {
		category = "Transportasi"
	} else if strings.Contains(lower, "indomaret") || strings.Contains(lower, "alfamart") || strings.Contains(lower, "superindo") {
		category = "Belanja Bulanan"
	} else if strings.Contains(lower, "apotek") || strings.Contains(lower, "klinik") || strings.Contains(lower, "obat") {
		category = "Kesehatan"
	}

	return &DraftTransaction{
		Type:                 "expense",
		Book:                 "keluarga",
		WalletID:             walletID,
		WalletName:           walletName,
		Category:             category,
		AllocationGroup:      alloc,
		Amount:               amount,
		Note:                 note,
		Date:                 time.Now().Format("2006-01-02"),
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
	var out []domain.SearchResult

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
