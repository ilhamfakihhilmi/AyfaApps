package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ayfa-api/internal/domain"
)

var wibZone = time.FixedZone("WIB", 7*3600)

var idWeekdays = []string{
	"Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu",
}

type VoiceParseInput struct {
	Transcript      string `json:"transcript"`
	Context         string `json:"context"` // auto | transaction | calendar_agenda | calendar_todo | calendar_belanja | calendar_link | maintenance_kendaraan | maintenance_servis | maintenance_rumah | maintenance_km
	DefaultAssignee string `json:"defaultAssignee,omitempty"`
	ClientDate      string `json:"clientDate,omitempty"` // YYYY-MM-DD
}

type VoiceFamilyContext struct {
	NowWIB        time.Time
	Wallets       []domain.Wallet
	Vehicles      []domain.Vehicle
	Members       []string
	CategoryRules map[string]string
}

type VoiceRawOutput struct {
	Intent              string `json:"intent"`
	Confidence          string `json:"confidence"`
	Reasoning           string `json:"reasoning"`
	TxType              string `json:"txType"`
	Book                string `json:"book"`
	Amount              int64  `json:"amount"`
	Category            string `json:"category"`
	AllocationGroup     string `json:"allocationGroup"`
	WalletHint          string `json:"walletHint"`
	ToWalletHint        string `json:"toWalletHint"`
	Note                string `json:"note"`
	Date                string `json:"date"`
	Time                string `json:"time"`
	Title               string `json:"title"`
	StartAt             string `json:"startAt"`
	EndAt               string `json:"endAt"`
	Location            string `json:"location"`
	DueDate             string `json:"dueDate"`
	AssigneeName        string `json:"assigneeName"`
	Priority            string `json:"priority"`
	Quantity            string `json:"quantity"`
	URL                 string `json:"url"`
	VehicleHint         string `json:"vehicleHint"`
	PlateNumber         string `json:"plateNumber"`
	VehicleKind         string `json:"vehicleKind"`
	OdometerKm          int64  `json:"odometerKm"`
	NextServiceKm       int64  `json:"nextServiceKm"`
	Workshop            string `json:"workshop"`
	HomeCategory        string `json:"homeCategory"`
	NextMaintenanceDate string `json:"nextMaintenanceDate"`
	WarrantyUntil       string `json:"warrantyUntil"`
}

type VoiceCalendarAgendaDraft struct {
	Title        string `json:"title"`
	StartAt      string `json:"startAt"`
	EndAt        string `json:"endAt"`
	Location     string `json:"location"`
	Description  string `json:"description"`
	BudgetAmount int64  `json:"budgetAmount"`
}

type VoiceCalendarTodoDraft struct {
	Title        string `json:"title"`
	DueDate      string `json:"dueDate"`
	AssigneeName string `json:"assigneeName"`
	Priority     string `json:"priority"`
}

type VoiceCalendarBelanjaDraft struct {
	Name           string `json:"name"`
	Quantity       string `json:"quantity"`
	EstimatedPrice int64  `json:"estimatedPrice"`
	Category       string `json:"category"`
}

type VoiceCalendarLinkDraft struct {
	Title    string `json:"title"`
	URL      string `json:"url"`
	Category string `json:"category"`
	Note     string `json:"note"`
}

type VoiceVehicleDraft struct {
	Name            string `json:"name"`
	PlateNumber     string `json:"plateNumber"`
	Kind            string `json:"kind"`
	OdometerKm      int64  `json:"odometerKm"`
	NextServiceKm   int64  `json:"nextServiceKm"`
	NextServiceDate string `json:"nextServiceDate"`
	TaxDueDate      string `json:"taxDueDate"`
	STNKDueDate     string `json:"stnkDueDate"`
}

type VoiceServiceLogDraft struct {
	VehicleID   string `json:"vehicleId"`
	VehicleName string `json:"vehicleName"`
	ServiceDate string `json:"serviceDate"`
	OdometerKm  int64  `json:"odometerKm"`
	Description string `json:"description"`
	CostAmount  int64  `json:"costAmount"`
	Workshop    string `json:"workshop"`
	WalletID    string `json:"walletId,omitempty"`
	WalletName  string `json:"walletName,omitempty"`
}

type VoiceHomeAssetDraft struct {
	Name                string `json:"name"`
	Category            string `json:"category"`
	WarrantyUntil       string `json:"warrantyUntil"`
	NextMaintenanceDate string `json:"nextMaintenanceDate"`
	EstimatedCost       int64  `json:"estimatedCost"`
	Note                string `json:"note"`
}

type VoiceKmDraft struct {
	VehicleID   string `json:"vehicleId"`
	VehicleName string `json:"vehicleName"`
	OdometerKm  int64  `json:"odometerKm"`
}

type VoiceParseResponse struct {
	Intent               string                     `json:"intent"`
	Group                string                     `json:"group"` // transaction | calendar | maintenance
	Confidence           string                     `json:"confidence"`
	Reasoning            string                     `json:"reasoning"`
	ExtractionSource     string                     `json:"extractionSource"` // gemini | local
	ExtractionModel      string                     `json:"extractionModel"`
	Transcript           string                     `json:"transcript"`
	RequiresConfirmation bool                       `json:"requiresConfirmation"`
	Transaction          *DraftTransaction          `json:"transaction,omitempty"`
	CalendarAgenda       *VoiceCalendarAgendaDraft  `json:"calendarAgenda,omitempty"`
	CalendarTodo         *VoiceCalendarTodoDraft    `json:"calendarTodo,omitempty"`
	CalendarBelanja      *VoiceCalendarBelanjaDraft `json:"calendarBelanja,omitempty"`
	CalendarLink         *VoiceCalendarLinkDraft    `json:"calendarLink,omitempty"`
	MaintenanceVehicle   *VoiceVehicleDraft         `json:"maintenanceVehicle,omitempty"`
	MaintenanceService   *VoiceServiceLogDraft      `json:"maintenanceService,omitempty"`
	MaintenanceHome      *VoiceHomeAssetDraft       `json:"maintenanceHome,omitempty"`
	MaintenanceKm        *VoiceKmDraft              `json:"maintenanceKm,omitempty"`
}

var validVoiceIntents = map[string]bool{
	"transaction":           true,
	"calendar_agenda":       true,
	"calendar_todo":         true,
	"calendar_belanja":      true,
	"calendar_link":         true,
	"maintenance_kendaraan": true,
	"maintenance_servis":    true,
	"maintenance_rumah":     true,
	"maintenance_km":        true,
}

var (
	voiceDateRegex     = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	voiceDateTimeRegex = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}`)
	voiceKmRegex       = regexp.MustCompile(`(?i)(?:\b(?:km|kilometer|odometer)\s*(\d[\d.,]*))|(\d[\d.,]*)\s*(ribu|rb|k)?\s*(?:km|kilometer)\b`)
	voiceTimeRegex     = regexp.MustCompile(`(?i)(?:jam|pukul)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(pagi|siang|sore|malam)?`)
	voiceQtyRegex      = regexp.MustCompile(`(?i)\b(\d+(?:[.,]\d+)?)\s*(kg|kilo|kilogram|gram|g|liter|l|pcs|buah|pouch|dus|kotak|bungkus|botol|ikat|pack|kaleng|renceng)\b`)
	voiceURLRegex      = regexp.MustCompile(`(?i)https?://\S+`)
	voicePlateRegex    = regexp.MustCompile(`\b([A-Z]{1,2}\s?\d{1,4}\s?[A-Z]{1,3})\b`)
)

func voiceIntentGroup(intent string) string {
	switch {
	case strings.HasPrefix(intent, "calendar_"):
		return "calendar"
	case strings.HasPrefix(intent, "maintenance_"):
		return "maintenance"
	default:
		return "transaction"
	}
}

func resolveVoiceNow(clientDate string) time.Time {
	now := time.Now().In(wibZone)
	cd := strings.TrimSpace(clientDate)
	if voiceDateRegex.MatchString(cd) {
		if t, err := time.ParseInLocation("2006-01-02", cd, wibZone); err == nil {
			return time.Date(t.Year(), t.Month(), t.Day(), now.Hour(), now.Minute(), 0, 0, wibZone)
		}
	}
	return now
}

func (s *ToolsService) ParseVoice(ctx context.Context, familyID string, in VoiceParseInput) (*VoiceParseResponse, error) {
	transcript := strings.TrimSpace(in.Transcript)
	if transcript == "" {
		return nil, fmt.Errorf("transkrip suara tidak boleh kosong")
	}
	in.Transcript = transcript
	in.Context = strings.ToLower(strings.TrimSpace(in.Context))
	if in.Context == "" || (in.Context != "auto" && !validVoiceIntents[in.Context]) {
		in.Context = "auto"
	}

	nowWIB := resolveVoiceNow(in.ClientDate)
	wallets, _ := s.store.ListWallets(ctx, familyID, false)
	vehicles, _ := s.store.ListVehicles(ctx, familyID, false)
	members, _ := s.store.ListMembers(ctx, familyID)
	memberNames := make([]string, 0, len(members))
	for _, m := range members {
		if nm := strings.TrimSpace(m.DisplayName); nm != "" {
			memberNames = append(memberNames, nm)
		}
	}
	rules := make(map[string]string)
	if fam, err := s.store.GetFamily(ctx, familyID); err == nil && fam != nil && fam.CategoryRules != nil {
		for k, v := range fam.CategoryRules {
			rules[k] = v
		}
	}

	famCtx := VoiceFamilyContext{
		NowWIB:        nowWIB,
		Wallets:       wallets,
		Vehicles:      vehicles,
		Members:       memberNames,
		CategoryRules: rules,
	}

	var (
		raw       *VoiceRawOutput
		usedModel string
		source    = "local"
		err       error
	)
	if s.voiceLLM != nil {
		raw, usedModel, err = s.voiceLLM(ctx, in, famCtx)
		if err == nil && raw != nil {
			source = "gemini"
			if usedModel == "" {
				usedModel = s.GeminiModel()
			}
		}
	} else if s.geminiAPIKey != "" {
		raw, usedModel, err = s.parseVoiceWithGemini(ctx, in, famCtx)
		if err == nil && raw != nil {
			source = "gemini"
		}
	}

	if raw == nil || err != nil {
		raw = parseVoiceLocalFallback(in, famCtx)
		usedModel = "local-rules"
		source = "local"
	}

	return normalizeVoiceResult(in, famCtx, raw, source, usedModel), nil
}

func (s *ToolsService) parseVoiceWithGemini(ctx context.Context, in VoiceParseInput, famCtx VoiceFamilyContext) (*VoiceRawOutput, string, error) {
	walletNames := make([]string, 0, len(famCtx.Wallets))
	for _, w := range famCtx.Wallets {
		walletNames = append(walletNames, w.Name)
	}
	vehicleDescs := make([]string, 0, len(famCtx.Vehicles))
	for _, v := range famCtx.Vehicles {
		if strings.TrimSpace(v.PlateNumber) != "" {
			vehicleDescs = append(vehicleDescs, fmt.Sprintf("%s (%s)", v.Name, v.PlateNumber))
		} else {
			vehicleDescs = append(vehicleDescs, v.Name)
		}
	}
	ruleLines := make([]string, 0, len(famCtx.CategoryRules))
	for k, v := range famCtx.CategoryRules {
		ruleLines = append(ruleLines, fmt.Sprintf("- \"%s\" => \"%s\"", k, v))
	}
	rulesBlock := "Belum ada aturan khusus."
	if len(ruleLines) > 0 {
		rulesBlock = strings.Join(ruleLines, "\n")
	}

	weekdayName := idWeekdays[int(famCtx.NowWIB.Weekday())]
	contextRule := "Mode AUTO: tentukan intent paling tepat dari daftar yang tersedia."
	if in.Context != "auto" {
		contextRule = fmt.Sprintf("WAJIB gunakan intent = \"%s\" (jangan ubah intent).", in.Context)
	}

	prompt := fmt.Sprintf(
		"Kamu adalah asisten suara pintar untuk aplikasi keluarga Indonesia 'AyFa'.\n"+
			"Ubah transkrip ucapan Bahasa Indonesia berikut menjadi data terstruktur.\n\n"+
			"KONTEKS WAKTU (WIB / UTC+7):\n"+
			"- Hari ini: %s, %s\n"+
			"- Jam sekarang: %s\n\n"+
			"DATA KELUARGA:\n"+
			"- Wallet aktif: %s\n"+
			"- Kendaraan terdaftar: %s\n"+
			"- Anggota keluarga: %s\n"+
			"- Default penanggung jawab: %s\n"+
			"- Aturan kategori yang sudah dipelajari dari user:\n%s\n\n"+
			"ATURAN INTENT:\n"+
			"%s\n"+
			"Pilihan intent:\n"+
			"- transaction: uang yang sudah/akan dibayar, diterima, atau ditransfer antar wallet (contoh: 'beli popok 145rb pakai DANA', 'gaji masuk 10 juta BCA', 'transfer 200rb ke tabungan').\n"+
			"- calendar_agenda: jadwal/acara/janji temu di tanggal atau jam tertentu (contoh: 'ingatkan kamis depan jam 9 pagi imunisasi Yasmine di klinik').\n"+
			"- calendar_todo: tugas/pengingat yang perlu dikerjakan tanpa lokasi acara (contoh: 'jangan lupa bayar pajak motor besok').\n"+
			"- calendar_belanja: daftar barang yang akan dibeli nanti (contoh: 'tambah daftar belanja beras 5 kilo sama minyak goreng').\n"+
			"- calendar_link: menyimpan tautan/URL penting.\n"+
			"- maintenance_kendaraan: mendaftarkan kendaraan baru (nama, plat nomor, jenis mobil/motor, odometer).\n"+
			"- maintenance_servis: catatan servis kendaraan (ganti oli, bengkel, odometer/km, biaya servis, wallet yang dipakai).\n"+
			"- maintenance_rumah: jadwal/aset perawatan rumah atau elektronik (cuci AC, filter air, kulkas, garansi).\n"+
			"- maintenance_km: update odometer/kilometer kendaraan saja.\n\n"+
			"ATURAN WAJIB:\n"+
			"1. Angka lisan Indonesia: 'seratus empat puluh lima ribu' = 145000, 'dua setengah juta' = 2500000, '650rb' = 650000. Semua nominal/amount/odometerKm/nextServiceKm harus integer tanpa desimal.\n"+
			"2. Jangan pernah mengarang angka, nominal, tanggal, atau KM yang tidak disebut user. Jika tidak ada, isi 0 atau \"\".\n"+
			"3. Format tanggal: YYYY-MM-DD (untuk date, dueDate, nextMaintenanceDate, warrantyUntil). Format jam transaksi: \"HH:MM\" 24-jam (field time). WAJIB konversi keterangan waktu Indonesia ke 24 jam: 'jam 08.30 malam' => '20:30', 'jam 8 malam' => '20:00', 'pukul 7 pagi' => '07:00', 'jam 2 siang' => '14:00', 'jam 5 sore' => '17:00', 'jam setengah 9 malam' => '20:30', 'jam 12 malam' => '00:00', 'jam 12 siang' => '12:00'. Jika user tidak menyebut jam, isi time: \"\". Jika user menyebut nominal uang (contoh: 'makan malam Rp20.000 jam 08.30 malam'), intent tetap \"transaction\" (BUKAN calendar_agenda)! Format waktu acara calendar_agenda: YYYY-MM-DDTHH:MM (untuk startAt, endAt). Hitung tanggal relatif (besok, lusa, kemarin, kamis depan, 3 bulan lagi) berdasarkan hari ini (%s, %s WIB).\n"+
			"4. Untuk maintenance_servis: jika user menyebut biaya servis, isi amount = biaya servis (rupiah) dan walletHint = metode bayar jika disebut.\n"+
			"5. Gunakan aturan kategori yang dipelajari user bila kata kunci cocok. Untuk makanan & minuman (seperti seblak, kebab, kopi, bakso, mie, jajan, boba), gunakan kategori \"Makan & Minum\".\n"+
			"6. Isi note/description secara ringkas dan rapi dalam Bahasa Indonesia (hapus kata pengisi seperti 'tadi habis' dan frasa jam/tanggal yang sudah dipindah ke field date/time).\n"+
			"7. Untuk field opsional berikut, isi dengan nilai yang diizinkan atau \"\" jika tidak relevan dengan intent:\n"+
			"   - txType: expense | income | transfer\n"+
			"   - book: keluarga | usaha\n"+
			"   - allocationGroup: needs | wants | savings\n"+
			"   - priority: rendah | sedang | tinggi\n"+
			"   - vehicleKind: mobil | motor\n"+
			"   - homeCategory: elektronik | rumah | perabot\n"+
			"8. KHUSUS calendar_agenda: 'title' harus singkat & bersih (buang kata pengisi seperti 'jadwal', 'agenda', 'ingatkan', serta buang tanggal/jam); ekstrak 'location' dari frasa 'di <tempat>' atau tujuan seperti 'ke Karawang'; isi 'amount': 0 kecuali user secara eksplisit menyebut budget/biaya dalam rupiah (JANGAN pernah menganggap angka tanggal seperti 'tanggal 31' sebagai amount!).\n"+
			"9. Isi confidence ('high'|'medium'|'low') dan reasoning 1 kalimat singkat Bahasa Indonesia menjelaskan keputusan intent & field utama.\n\n"+
			"TRANSKRIP SUARA:\n\"%s\"",
		weekdayName,
		famCtx.NowWIB.Format("2006-01-02"),
		famCtx.NowWIB.Format("15:04"),
		strings.Join(walletNames, ", "),
		strings.Join(vehicleDescs, ", "),
		strings.Join(famCtx.Members, ", "),
		in.DefaultAssignee,
		rulesBlock,
		contextRule,
		weekdayName,
		famCtx.NowWIB.Format("2006-01-02"),
		in.Transcript,
	)

	schema := map[string]any{
		"type": "OBJECT",
		"properties": map[string]any{
			"intent": map[string]any{
				"type": "STRING",
				"enum": []string{
					"transaction",
					"calendar_agenda",
					"calendar_todo",
					"calendar_belanja",
					"calendar_link",
					"maintenance_kendaraan",
					"maintenance_servis",
					"maintenance_rumah",
					"maintenance_km",
				},
			},
			"confidence":          map[string]any{"type": "STRING", "enum": []string{"high", "medium", "low"}},
			"reasoning":           map[string]any{"type": "STRING"},
			"txType":              map[string]any{"type": "STRING"},
			"book":                map[string]any{"type": "STRING"},
			"amount":              map[string]any{"type": "INTEGER"},
			"category":            map[string]any{"type": "STRING"},
			"allocationGroup":     map[string]any{"type": "STRING"},
			"walletHint":          map[string]any{"type": "STRING"},
			"toWalletHint":        map[string]any{"type": "STRING"},
			"note":                map[string]any{"type": "STRING"},
			"date":                map[string]any{"type": "STRING"},
			"time":                map[string]any{"type": "STRING"},
			"title":               map[string]any{"type": "STRING"},
			"startAt":             map[string]any{"type": "STRING"},
			"endAt":               map[string]any{"type": "STRING"},
			"location":            map[string]any{"type": "STRING"},
			"dueDate":             map[string]any{"type": "STRING"},
			"assigneeName":        map[string]any{"type": "STRING"},
			"priority":            map[string]any{"type": "STRING"},
			"quantity":            map[string]any{"type": "STRING"},
			"url":                 map[string]any{"type": "STRING"},
			"vehicleHint":         map[string]any{"type": "STRING"},
			"plateNumber":         map[string]any{"type": "STRING"},
			"vehicleKind":         map[string]any{"type": "STRING"},
			"odometerKm":          map[string]any{"type": "INTEGER"},
			"nextServiceKm":       map[string]any{"type": "INTEGER"},
			"workshop":            map[string]any{"type": "STRING"},
			"homeCategory":        map[string]any{"type": "STRING"},
			"nextMaintenanceDate": map[string]any{"type": "STRING"},
			"warrantyUntil":       map[string]any{"type": "STRING"},
		},
		"required": []string{
			"intent", "confidence", "reasoning",
			"txType", "book", "amount", "category", "allocationGroup",
			"walletHint", "toWalletHint", "note", "date", "time",
			"title", "startAt", "endAt", "location",
			"dueDate", "assigneeName", "priority", "quantity", "url",
			"vehicleHint", "plateNumber", "vehicleKind", "odometerKm", "nextServiceKm",
			"workshop", "homeCategory", "nextMaintenanceDate", "warrantyUntil",
		},
	}

	reqBody := map[string]any{
		"contents": []map[string]any{
			{
				"parts": []map[string]any{
					{"text": prompt},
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
		return nil, "", err
	}

	modelsToTry := s.geminiModelsToTry()

	var (
		body      []byte
		usedModel string
		lastErr   error
	)
	for _, model := range modelsToTry {
		gCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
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
			log.Printf("[voice-ai] model=%s failed: %v", model, err)
			lastErr = err
			continue
		}
		respBody, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
		_ = resp.Body.Close()
		cancel()
		if err != nil {
			log.Printf("[voice-ai] model=%s read failed: %v", model, err)
			lastErr = err
			continue
		}
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			snippet := strings.TrimSpace(string(respBody))
			if len(snippet) > 300 {
				snippet = snippet[:300]
			}
			log.Printf("[voice-ai] model=%s status=%d body=%s", model, resp.StatusCode, snippet)
			lastErr = fmt.Errorf("gemini %s status %d", model, resp.StatusCode)
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			snippet := strings.TrimSpace(string(respBody))
			if len(snippet) > 300 {
				snippet = snippet[:300]
			}
			log.Printf("[voice-ai] model=%s status=%d body=%s", model, resp.StatusCode, snippet)
			return nil, "", fmt.Errorf("gemini %s status %d", model, resp.StatusCode)
		}
		body = respBody
		usedModel = model
		break
	}
	if len(body) == 0 {
		if lastErr != nil {
			return nil, "", lastErr
		}
		return nil, "", fmt.Errorf("gemini voice tidak mengembalikan respons")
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
		return nil, "", err
	}
	if len(gResp.Candidates) == 0 || len(gResp.Candidates[0].Content.Parts) == 0 {
		return nil, "", fmt.Errorf("gemini voice tidak mengembalikan hasil")
	}
	jsonText := strings.TrimSpace(gResp.Candidates[0].Content.Parts[0].Text)
	jsonText = strings.TrimPrefix(jsonText, "```json")
	jsonText = strings.TrimPrefix(jsonText, "```")
	jsonText = strings.TrimSuffix(jsonText, "```")
	jsonText = strings.TrimSpace(jsonText)

	var out VoiceRawOutput
	if err := json.Unmarshal([]byte(jsonText), &out); err != nil {
		return nil, "", err
	}
	return &out, usedModel, nil
}

func resolveVoiceWallet(hint, transcript string, wallets []domain.Wallet, excludeID string) *domain.Wallet {
	if len(wallets) == 0 {
		return nil
	}
	h := strings.ToLower(strings.TrimSpace(hint))
	if h != "" {
		// Exact or substring match
		for i := range wallets {
			if wallets[i].ID == excludeID {
				continue
			}
			wn := strings.ToLower(strings.TrimSpace(wallets[i].Name))
			if wn != "" && (wn == h || strings.Contains(wn, h) || strings.Contains(h, wn)) {
				return &wallets[i]
			}
		}
		if w := matchWalletInText(h, wallets, excludeID); w != nil {
			return w
		}
	}
	src, dst := detectWallets(transcript, wallets)
	if excludeID == "" && src != nil {
		return src
	}
	if excludeID != "" && dst != nil && dst.ID != excludeID {
		return dst
	}
	if w := matchWalletInText(transcript, wallets, excludeID); w != nil {
		return w
	}
	for i := range wallets {
		if wallets[i].ID != excludeID {
			return &wallets[i]
		}
	}
	return &wallets[0]
}

func resolveVoiceVehicle(hint, transcript string, vehicles []domain.Vehicle, fallbackFirst bool) *domain.Vehicle {
	if len(vehicles) == 0 {
		return nil
	}
	candidates := []string{strings.ToLower(strings.TrimSpace(hint)), strings.ToLower(strings.TrimSpace(transcript))}
	for _, text := range candidates {
		if text == "" {
			continue
		}
		for i := range vehicles {
			vn := strings.ToLower(strings.TrimSpace(vehicles[i].Name))
			plate := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(vehicles[i].PlateNumber), " ", ""))
			if vn != "" && strings.Contains(text, vn) {
				return &vehicles[i]
			}
			if plate != "" && strings.Contains(strings.ReplaceAll(text, " ", ""), plate) {
				return &vehicles[i]
			}
		}
		for i := range vehicles {
			tokens := strings.FieldsFunc(strings.ToLower(vehicles[i].Name), func(r rune) bool {
				return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
			})
			for _, tok := range tokens {
				if len(tok) >= 3 && strings.Contains(text, tok) {
					return &vehicles[i]
				}
			}
		}
	}
	if fallbackFirst {
		return &vehicles[0]
	}
	return nil
}

func cleanVoiceDate(s, fallback string) string {
	v := strings.TrimSpace(s)
	if len(v) >= 10 && voiceDateRegex.MatchString(v[:10]) {
		return v[:10]
	}
	return fallback
}

func cleanVoiceDateTime(s string, fallback time.Time) string {
	v := strings.TrimSpace(s)
	if len(v) >= 16 && voiceDateTimeRegex.MatchString(v[:16]) {
		return v[:16]
	}
	if len(v) >= 10 && voiceDateRegex.MatchString(v[:10]) {
		return v[:10] + "T" + fallback.Format("15:04")
	}
	return fallback.Format("2006-01-02T15:04")
}

func normalizeVoiceResult(in VoiceParseInput, famCtx VoiceFamilyContext, raw *VoiceRawOutput, source, usedModel string) *VoiceParseResponse {
	intent := strings.ToLower(strings.TrimSpace(raw.Intent))
	if in.Context != "auto" && validVoiceIntents[in.Context] {
		intent = in.Context
	}
	if !validVoiceIntents[intent] {
		intent = "transaction"
	}

	conf := strings.ToLower(strings.TrimSpace(raw.Confidence))
	if conf != "high" && conf != "medium" && conf != "low" {
		if source == "gemini" {
			conf = "high"
		} else {
			conf = "medium"
		}
	}

	todayStr := famCtx.NowWIB.Format("2006-01-02")
	res := &VoiceParseResponse{
		Intent:               intent,
		Group:                voiceIntentGroup(intent),
		Confidence:           conf,
		Reasoning:            strings.TrimSpace(raw.Reasoning),
		ExtractionSource:     source,
		ExtractionModel:      usedModel,
		Transcript:           in.Transcript,
		RequiresConfirmation: true,
	}

	switch intent {
	case "transaction":
		txType := strings.ToLower(strings.TrimSpace(raw.TxType))
		if txType != "income" && txType != "transfer" {
			txType = "expense"
		}
		book := "keluarga"
		if strings.ToLower(strings.TrimSpace(raw.Book)) == "usaha" && txType != "transfer" {
			book = "usaha"
		}
		alloc := strings.ToLower(strings.TrimSpace(raw.AllocationGroup))
		if alloc != "wants" && alloc != "savings" {
			if txType == "transfer" {
				alloc = "savings"
			} else {
				alloc = "needs"
			}
		}
		amount := raw.Amount
		if amount < 0 {
			amount = -amount
		}
		note := strings.TrimSpace(raw.Note)
		if note == "" {
			note = in.Transcript
		}
		cat := strings.TrimSpace(raw.Category)
		if cat == "" {
			if txType == "transfer" {
				cat = "Transfer"
			} else if txType == "income" {
				cat = "Pemasukan Lainnya"
			} else {
				cat = "Belanja Bulanan"
			}
		}
		// Always respect learned family CategoryRules (except transfers)
		if txType != "transfer" {
			if _, ruleCat := matchCategoryRule(famCtx.CategoryRules, in.Transcript+" "+note+" "+raw.Title); ruleCat != "" {
				cat = ruleCat
			}
		}

		srcW := resolveVoiceWallet(raw.WalletHint, in.Transcript, famCtx.Wallets, "")
		var walletID, walletName, toWalletID, toWalletName string
		if srcW != nil {
			walletID = srcW.ID
			walletName = srcW.Name
		}
		if txType == "transfer" && len(famCtx.Wallets) > 1 {
			dstW := resolveVoiceWallet(raw.ToWalletHint, in.Transcript, famCtx.Wallets, walletID)
			if dstW != nil && dstW.ID != walletID {
				toWalletID = dstW.ID
				toWalletName = dstW.Name
			}
		}

		txTime := normalizeTxHHMM(raw.Time)
		if txTime == "" {
			txTime = extractSpokenOrReceiptTime(in.Transcript)
		}

		res.Transaction = &DraftTransaction{
			Type:                 txType,
			Book:                 book,
			WalletID:             walletID,
			WalletName:           walletName,
			ToWalletID:           toWalletID,
			ToWalletName:         toWalletName,
			Category:             cat,
			AllocationGroup:      alloc,
			Amount:               amount,
			Note:                 note,
			Date:                 cleanVoiceDate(raw.Date, todayStr),
			Time:                 txTime,
			ExtractionSource:     source,
			ExtractionModel:      usedModel,
			Confidence:           conf,
			Reasoning:            res.Reasoning,
			RawText:              in.Transcript,
			RequiresConfirmation: true,
		}

	case "calendar_agenda":
		title := strings.TrimSpace(raw.Title)
		if title == "" {
			title = strings.TrimSpace(raw.Note)
		}
		if title == "" {
			title = in.Transcript
		}
		defaultStart := famCtx.NowWIB.Add(time.Hour)
		if spokenT := extractSpokenOrReceiptTime(in.Transcript); spokenT != "" {
			if pt, err := time.ParseInLocation("15:04", spokenT, wibZone); err == nil {
				defaultStart = time.Date(defaultStart.Year(), defaultStart.Month(), defaultStart.Day(), pt.Hour(), pt.Minute(), 0, 0, wibZone)
			}
		}
		startAt := cleanVoiceDateTime(raw.StartAt, defaultStart)
		endAt := strings.TrimSpace(raw.EndAt)
		if len(endAt) >= 16 && voiceDateTimeRegex.MatchString(endAt[:16]) {
			endAt = endAt[:16]
		} else if parsedStart, err := time.ParseInLocation("2006-01-02T15:04", startAt, wibZone); err == nil {
			endAt = parsedStart.Add(time.Hour).Format("2006-01-02T15:04")
		} else {
			endAt = ""
		}
		desc := strings.TrimSpace(raw.Note)
		if desc == "" {
			desc = in.Transcript
		}
		budget := raw.Amount
		if budget < 0 {
			budget = 0
		}
		res.CalendarAgenda = &VoiceCalendarAgendaDraft{
			Title:        title,
			StartAt:      startAt,
			EndAt:        endAt,
			Location:     strings.TrimSpace(raw.Location),
			Description:  desc,
			BudgetAmount: budget,
		}

	case "calendar_todo":
		title := strings.TrimSpace(raw.Title)
		if title == "" {
			title = strings.TrimSpace(raw.Note)
		}
		if title == "" {
			title = in.Transcript
		}
		priority := strings.ToLower(strings.TrimSpace(raw.Priority))
		if priority != "rendah" && priority != "tinggi" {
			priority = "sedang"
		}
		assignee := strings.TrimSpace(raw.AssigneeName)
		if assignee == "" {
			assignee = strings.TrimSpace(in.DefaultAssignee)
		}
		due := cleanVoiceDate(raw.DueDate, cleanVoiceDate(raw.Date, ""))
		res.CalendarTodo = &VoiceCalendarTodoDraft{
			Title:        title,
			DueDate:      due,
			AssigneeName: assignee,
			Priority:     priority,
		}

	case "calendar_belanja":
		name := strings.TrimSpace(raw.Title)
		if name == "" {
			name = strings.TrimSpace(raw.Note)
		}
		if name == "" {
			name = in.Transcript
		}
		qty := strings.TrimSpace(raw.Quantity)
		if qty == "" {
			qty = "1"
		}
		cat := strings.TrimSpace(raw.Category)
		if cat == "" {
			cat = "Dapur"
		}
		if _, ruleCat := matchCategoryRule(famCtx.CategoryRules, in.Transcript+" "+name); ruleCat != "" {
			cat = ruleCat
		}
		est := raw.Amount
		if est < 0 {
			est = 0
		}
		res.CalendarBelanja = &VoiceCalendarBelanjaDraft{
			Name:           name,
			Quantity:       qty,
			EstimatedPrice: est,
			Category:       cat,
		}

	case "calendar_link":
		title := strings.TrimSpace(raw.Title)
		if title == "" {
			title = in.Transcript
		}
		cat := strings.TrimSpace(raw.Category)
		if cat == "" {
			cat = "Dokumen"
		}
		note := strings.TrimSpace(raw.Note)
		if note == "" {
			note = in.Transcript
		}
		res.CalendarLink = &VoiceCalendarLinkDraft{
			Title:    title,
			URL:      strings.TrimSpace(raw.URL),
			Category: cat,
			Note:     note,
		}

	case "maintenance_kendaraan":
		name := strings.TrimSpace(raw.Title)
		if name == "" {
			name = strings.TrimSpace(raw.VehicleHint)
		}
		if name == "" {
			name = in.Transcript
		}
		kind := strings.ToLower(strings.TrimSpace(raw.VehicleKind))
		if kind != "motor" {
			kind = "mobil"
		}
		km := raw.OdometerKm
		if km < 0 {
			km = 0
		}
		nextKm := raw.NextServiceKm
		if nextKm <= 0 && km > 0 {
			nextKm = km + 5000
		}
		res.MaintenanceVehicle = &VoiceVehicleDraft{
			Name:          name,
			PlateNumber:   strings.ToUpper(strings.TrimSpace(raw.PlateNumber)),
			Kind:          kind,
			OdometerKm:    km,
			NextServiceKm: nextKm,
		}

	case "maintenance_servis":
		veh := resolveVoiceVehicle(raw.VehicleHint, in.Transcript, famCtx.Vehicles, true)
		var vehicleID, vehicleName string
		if veh != nil {
			vehicleID = veh.ID
			vehicleName = veh.Name
		}
		km := raw.OdometerKm
		if km < 0 {
			km = 0
		}
		if km == 0 && veh != nil {
			km = veh.OdometerKm
		}
		cost := raw.Amount
		if cost < 0 {
			cost = 0
		}
		desc := strings.TrimSpace(raw.Note)
		if desc == "" {
			desc = strings.TrimSpace(raw.Title)
		}
		if desc == "" {
			desc = in.Transcript
		}
		svcDate := cleanVoiceDate(raw.Date, todayStr)
		var walletID, walletName string
		if cost > 0 && len(famCtx.Wallets) > 0 {
			srcW := resolveVoiceWallet(raw.WalletHint, in.Transcript, famCtx.Wallets, "")
			if srcW != nil {
				walletID = srcW.ID
				walletName = srcW.Name
			}
		}
		res.MaintenanceService = &VoiceServiceLogDraft{
			VehicleID:   vehicleID,
			VehicleName: vehicleName,
			ServiceDate: svcDate,
			OdometerKm:  km,
			Description: desc,
			CostAmount:  cost,
			Workshop:    strings.TrimSpace(raw.Workshop),
			WalletID:    walletID,
			WalletName:  walletName,
		}
		// Companion transaction draft so UI can offer 1-click "Sekalian catat pengeluaran ke Keuangan"
		if cost > 0 {
			txNote := desc
			if vehicleName != "" {
				txNote = fmt.Sprintf("Servis %s: %s", vehicleName, desc)
			}
			txCat := "Transportasi"
			if _, ruleCat := matchCategoryRule(famCtx.CategoryRules, in.Transcript+" "+txNote); ruleCat != "" {
				txCat = ruleCat
			}
			txTime := normalizeTxHHMM(raw.Time)
			if txTime == "" {
				txTime = extractSpokenOrReceiptTime(in.Transcript)
			}
			res.Transaction = &DraftTransaction{
				Type:                 "expense",
				Book:                 "keluarga",
				WalletID:             walletID,
				WalletName:           walletName,
				Category:             txCat,
				AllocationGroup:      "needs",
				Amount:               cost,
				Note:                 txNote,
				Date:                 svcDate,
				Time:                 txTime,
				ExtractionSource:     source,
				ExtractionModel:      usedModel,
				Confidence:           conf,
				Reasoning:            res.Reasoning,
				RawText:              in.Transcript,
				RequiresConfirmation: true,
			}
		}

	case "maintenance_rumah":
		name := strings.TrimSpace(raw.Title)
		if name == "" {
			name = strings.TrimSpace(raw.Note)
		}
		if name == "" {
			name = in.Transcript
		}
		cat := strings.ToLower(strings.TrimSpace(raw.HomeCategory))
		if cat != "rumah" && cat != "perabot" {
			cat = "elektronik"
		}
		note := strings.TrimSpace(raw.Note)
		if note == "" {
			note = in.Transcript
		}
		est := raw.Amount
		if est < 0 {
			est = 0
		}
		res.MaintenanceHome = &VoiceHomeAssetDraft{
			Name:                name,
			Category:            cat,
			WarrantyUntil:       cleanVoiceDate(raw.WarrantyUntil, ""),
			NextMaintenanceDate: cleanVoiceDate(raw.NextMaintenanceDate, cleanVoiceDate(raw.Date, "")),
			EstimatedCost:       est,
			Note:                note,
		}

	case "maintenance_km":
		veh := resolveVoiceVehicle(raw.VehicleHint, in.Transcript, famCtx.Vehicles, true)
		var vehicleID, vehicleName string
		if veh != nil {
			vehicleID = veh.ID
			vehicleName = veh.Name
		}
		km := raw.OdometerKm
		if km < 0 {
			km = 0
		}
		res.MaintenanceKm = &VoiceKmDraft{
			VehicleID:   vehicleID,
			VehicleName: vehicleName,
			OdometerKm:  km,
		}
	}

	return res
}

func parseVoiceKmLocal(text string) int64 {
	m := voiceKmRegex.FindStringSubmatch(text)
	if len(m) >= 4 {
		rawNum := m[1]
		if rawNum == "" {
			rawNum = m[2]
		}
		clean := strings.ReplaceAll(strings.ReplaceAll(rawNum, ".", ""), ",", "")
		if v, err := strconv.ParseInt(clean, 10, 64); err == nil && v > 0 {
			if strings.TrimSpace(m[3]) != "" {
				return v * 1000
			}
			return v
		}
	}
	return 0
}

func parseVoiceFutureDateLocal(text string, now time.Time) (dateStr string, found bool) {
	lower := strings.ToLower(text)
	if strings.Contains(lower, "kemarin") {
		return now.AddDate(0, 0, -1).Format("2006-01-02"), true
	}
	if strings.Contains(lower, "besok") {
		return now.AddDate(0, 0, 1).Format("2006-01-02"), true
	}
	if strings.Contains(lower, "lusa") {
		return now.AddDate(0, 0, 2).Format("2006-01-02"), true
	}
	if strings.Contains(lower, "hari ini") {
		return now.Format("2006-01-02"), true
	}
	if strings.Contains(lower, "minggu depan") {
		return now.AddDate(0, 0, 7).Format("2006-01-02"), true
	}
	if strings.Contains(lower, "bulan depan") {
		return now.AddDate(0, 1, 0).Format("2006-01-02"), true
	}
	monthsRe := regexp.MustCompile(`(\d+)\s+bulan\s+lagi`)
	if m := monthsRe.FindStringSubmatch(lower); len(m) == 2 {
		if n, err := strconv.Atoi(m[1]); err == nil && n > 0 && n <= 60 {
			return now.AddDate(0, n, 0).Format("2006-01-02"), true
		}
	}
	daysRe := regexp.MustCompile(`(\d+)\s+hari\s+lagi`)
	if m := daysRe.FindStringSubmatch(lower); len(m) == 2 {
		if n, err := strconv.Atoi(m[1]); err == nil && n > 0 && n <= 365 {
			return now.AddDate(0, 0, n).Format("2006-01-02"), true
		}
	}
	if m := waDateShortIDRegex.FindStringSubmatch(msgDateClean(text)); len(m) >= 3 {
		day, err := strconv.Atoi(m[1])
		month := idMonthMap[strings.ToLower(m[2])]
		if err == nil && month >= 1 && month <= 12 && day >= 1 && day <= 31 {
			year := now.Year()
			explicitYear := false
			if len(m) >= 4 && strings.TrimSpace(m[3]) != "" {
				if y, err := strconv.Atoi(m[3]); err == nil && y >= 2000 && y <= 2100 {
					year = y
					explicitYear = true
				}
			}
			t := time.Date(year, time.Month(month), day, 0, 0, 0, 0, wibZone)
			if !explicitYear && t.Before(time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, wibZone).AddDate(0, 0, -1)) {
				t = time.Date(year+1, time.Month(month), day, 0, 0, 0, 0, wibZone)
			}
			return t.Format("2006-01-02"), true
		}
	}
	if d := extractReceiptDate(text); d != "" {
		return d, true
	}
	return now.Format("2006-01-02"), false
}

func msgDateClean(text string) string {
	return strings.TrimSpace(text)
}

var (
	voiceDatePhraseRe = regexp.MustCompile(`(?i)\b(?:tanggal|tgl)\s+\d{1,2}(?:\s+(?:jan|januari|feb|februari|mar|maret|apr|april|mei|jun|juni|jul|juli|agu|agustus|sep|sept|september|okt|oktober|nov|november|des|desember)(?:\s+20\d{2})?)?\b`)
	voiceDayMonthRe   = regexp.MustCompile(`(?i)\b\d{1,2}\s+(?:jan|januari|feb|februari|mar|maret|apr|april|mei|jun|juni|jul|juli|agu|agustus|sep|sept|september|okt|oktober|nov|november|des|desember)(?:\s+20\d{2})?\b`)
	voiceRelPhraseRe  = regexp.MustCompile(`(?i)\b(?:\d+\s+(?:bulan|hari)\s+lagi|hari\s+ini|besok|lusa|kemarin|minggu\s+depan|bulan\s+depan)\b`)
	voiceLeadFillerRe = regexp.MustCompile(`(?i)^(?:tolong\s+|catat\s+|buat(?:kan)?\s+|tambah(?:kan)?\s+)?(?:jadwal|agenda|ingatkan|pengingat)\s+`)
	voiceDestLocRe    = regexp.MustCompile(`(?i)\b(?:pulang|pergi|berangkat|jalan|trip|liburan|mudik)\s+ke\s+(.+?)(?:\s+(?:tanggal|tgl|jam|pukul|besok|lusa|hari ini|minggu depan|bulan depan|budget|anggaran|biaya)\b|$)`)
)

func stripDatesForAmount(text string) string {
	s := voiceDatePhraseRe.ReplaceAllString(text, " ")
	s = voiceDayMonthRe.ReplaceAllString(s, " ")
	s = halfHourSpokenRegex.ReplaceAllString(s, " ")
	s = voiceTimeRegex.ReplaceAllString(s, " ")
	s = voiceRelPhraseRe.ReplaceAllString(s, " ")
	return s
}

func capitalizeFirst(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	r := []rune(s)
	if r[0] >= 'a' && r[0] <= 'z' {
		r[0] = r[0] - ('a' - 'A')
	}
	return string(r)
}

func parseVoiceLocalFallback(in VoiceParseInput, famCtx VoiceFamilyContext) *VoiceRawOutput {
	msg := in.Transcript
	lower := strings.ToLower(msg)
	dateStr, dateFound := parseVoiceFutureDateLocal(msg, famCtx.NowWIB)

	km := parseVoiceKmLocal(msg)
	cleanedForAmount := stripDatesForAmount(msg)
	if km > 0 {
		cleanedForAmount = voiceKmRegex.ReplaceAllString(cleanedForAmount, " ")
	}
	amount := parseIndonesianAmount(cleanedForAmount)
	spokenTime := extractSpokenOrReceiptTime(msg)

	intent := in.Context
	if intent == "auto" {
		hasExplicitCalendarKW := strings.Contains(lower, "ingatkan") || strings.Contains(lower, "jadwal") || strings.Contains(lower, "agenda") || strings.Contains(lower, "janji") || strings.Contains(lower, "imunisasi") || strings.Contains(lower, "kontrol dokter")
		switch {
		case strings.Contains(lower, "servis") || strings.Contains(lower, "service") || strings.Contains(lower, "ganti oli") || strings.Contains(lower, "bengkel") || strings.Contains(lower, "tune up"):
			intent = "maintenance_servis"
		case strings.Contains(lower, "cuci ac") || strings.Contains(lower, "servis ac") || strings.Contains(lower, "filter air") || strings.Contains(lower, "garansi") || strings.Contains(lower, "perawatan rumah") || strings.Contains(lower, "kulkas") || strings.Contains(lower, "mesin cuci"):
			intent = "maintenance_rumah"
		case strings.Contains(lower, "odometer") || (strings.Contains(lower, "update") && strings.Contains(lower, "km")):
			intent = "maintenance_km"
		case strings.Contains(lower, "daftar belanja") || strings.Contains(lower, "list belanja") || strings.Contains(lower, "tambah belanja") || strings.Contains(lower, "belanjaan"):
			intent = "calendar_belanja"
		case strings.Contains(lower, "jangan lupa") || strings.Contains(lower, "to-do") || strings.Contains(lower, "todo") || strings.Contains(lower, "tugas"):
			intent = "calendar_todo"
		case hasExplicitCalendarKW || ((voiceTimeRegex.MatchString(lower) || spokenTime != "") && amount < 1000) || ((dateFound || strings.Contains(lower, "tanggal") || strings.Contains(lower, "tgl")) && amount < 1000 && !strings.Contains(lower, "beli") && !strings.Contains(lower, "bayar") && !strings.Contains(lower, "gaji") && !strings.Contains(lower, "transfer") && !strings.Contains(lower, "jual") && !strings.Contains(lower, "omzet") && !strings.Contains(lower, "terima") && !strings.Contains(lower, "masuk")):
			intent = "calendar_agenda"
		default:
			intent = "transaction"
		}
	}

	if intent != "transaction" && amount < 1000 {
		amount = 0
	}

	out := &VoiceRawOutput{
		Intent:     intent,
		Confidence: "medium",
		Reasoning:  "Dianalisis otomatis dengan parser lokal (mode offline/cadangan).",
		Amount:     amount,
		Date:       dateStr,
		Time:       spokenTime,
		Note:       msg,
		Title:      msg,
		OdometerKm: km,
	}

	switch intent {
	case "transaction":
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
			} else {
				category = "Pemasukan Lainnya"
			}
		} else {
			category, alloc = AutoCategorizeExpense(msg, famCtx.CategoryRules)
		}
		book := "keluarga"
		if strings.Contains(lower, "usaha") || strings.Contains(lower, "bahan") || strings.Contains(lower, "kue") || strings.Contains(lower, "jualan") || strings.Contains(lower, "omzet") {
			book = "usaha"
		}
		out.TxType = txType
		out.Book = book
		out.Category = category
		out.AllocationGroup = alloc

	case "calendar_agenda":
		hour, minute := 9, 0
		if spokenTime != "" {
			if pt, err := time.ParseInLocation("15:04", spokenTime, wibZone); err == nil {
				hour, minute = pt.Hour(), pt.Minute()
			}
		}
		out.StartAt = fmt.Sprintf("%sT%02d:%02d", dateStr, hour, minute)
		if t, err := time.ParseInLocation("2006-01-02T15:04", out.StartAt, wibZone); err == nil {
			out.EndAt = t.Add(time.Hour).Format("2006-01-02T15:04")
		}
		locRe := regexp.MustCompile(`(?i)\bdi\s+(.+?)(?:\s+(?:tanggal|tgl|jam|pukul|besok|lusa|hari ini|minggu depan|bulan depan|budget|anggaran|biaya)\b|$)`)
		if lm := locRe.FindStringSubmatch(msg); len(lm) == 2 {
			out.Location = strings.TrimSpace(lm[1])
		} else if dm := voiceDestLocRe.FindStringSubmatch(msg); len(dm) == 2 {
			out.Location = strings.TrimSpace(dm[1])
		}
		cleanTitle := voiceLeadFillerRe.ReplaceAllString(msg, "")
		cleanTitle = voiceDatePhraseRe.ReplaceAllString(cleanTitle, " ")
		cleanTitle = voiceDayMonthRe.ReplaceAllString(cleanTitle, " ")
		cleanTitle = voiceTimeRegex.ReplaceAllString(cleanTitle, " ")
		cleanTitle = voiceRelPhraseRe.ReplaceAllString(cleanTitle, " ")
		cleanTitle = strings.Join(strings.Fields(strings.Trim(cleanTitle, " ,.-")), " ")
		if cleanTitle != "" {
			out.Title = capitalizeFirst(cleanTitle)
		}

	case "calendar_todo":
		if dateFound {
			out.DueDate = dateStr
		}
		out.AssigneeName = in.DefaultAssignee
		if strings.Contains(lower, "penting") || strings.Contains(lower, "urgent") || strings.Contains(lower, "mendesak") {
			out.Priority = "tinggi"
		} else if strings.Contains(lower, "santai") || strings.Contains(lower, "rendah") {
			out.Priority = "rendah"
		} else {
			out.Priority = "sedang"
		}

	case "calendar_belanja":
		if qm := voiceQtyRegex.FindStringSubmatch(msg); len(qm) == 3 {
			unit := strings.ToLower(qm[2])
			if unit == "kilo" || unit == "kilogram" {
				unit = "kg"
			}
			out.Quantity = qm[1] + " " + unit
		} else {
			out.Quantity = "1"
		}
		out.Category = "Dapur"
		if strings.Contains(lower, "susu") || strings.Contains(lower, "popok") || strings.Contains(lower, "anak") {
			out.Category = "Anak"
		} else if strings.Contains(lower, "sabun") || strings.Contains(lower, "pel") || strings.Contains(lower, "tisu") {
			out.Category = "Rumah"
		}

	case "calendar_link":
		if um := voiceURLRegex.FindString(msg); um != "" {
			out.URL = um
		}
		out.Category = "Dokumen"

	case "maintenance_kendaraan":
		if strings.Contains(lower, "motor") || strings.Contains(lower, "vario") || strings.Contains(lower, "nmax") || strings.Contains(lower, "beat") || strings.Contains(lower, "pcx") || strings.Contains(lower, "vespa") {
			out.VehicleKind = "motor"
		} else {
			out.VehicleKind = "mobil"
		}
		if pm := voicePlateRegex.FindString(strings.ToUpper(msg)); pm != "" {
			out.PlateNumber = pm
		}
		if km > 0 {
			out.NextServiceKm = km + 5000
		}

	case "maintenance_servis":
		wsRe := regexp.MustCompile(`(?i)\b(?:di\s+bengkel|bengkel)\s+([a-zA-Z0-9 .&-]+)`)
		if wm := wsRe.FindStringSubmatch(msg); len(wm) == 2 {
			out.Workshop = strings.TrimSpace(wm[1])
		}

	case "maintenance_rumah":
		out.HomeCategory = "elektronik"
		if strings.Contains(lower, "atap") || strings.Contains(lower, "cat") || strings.Contains(lower, "rumah") {
			out.HomeCategory = "rumah"
		}
		if dateFound {
			out.NextMaintenanceDate = dateStr
		}
	}

	return out
}
