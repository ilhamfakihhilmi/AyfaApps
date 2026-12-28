package service

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"time"
	"unicode"

	"ayfa-api/internal/reference"
)

type pdfLine struct {
	text    string
	bold    bool
	size    int
	space   float64
	divider bool
}

type simplePDFBuilder struct {
	pages        [][]pdfLine
	current      []pdfLine
	y            float64
	footerPrefix string
}

const (
	pdfPageW   = 595.0
	pdfPageH   = 842.0
	pdfMarginX = 48.0
	pdfTopY    = 792.0
	pdfBotY    = 52.0
)

func newSimplePDFBuilder() *simplePDFBuilder {
	return &simplePDFBuilder{y: pdfTopY}
}

func newSimplePDFBuilderWithFooter(footerPrefix string) *simplePDFBuilder {
	return &simplePDFBuilder{y: pdfTopY, footerPrefix: strings.TrimSpace(footerPrefix)}
}

func sanitizePDFText(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch r {
		case '–', '—':
			b.WriteByte('-')
		case '•':
			b.WriteString("*")
		case '’', '‘':
			b.WriteByte('\'')
		case '“', '”':
			b.WriteByte('"')
		case '≥':
			b.WriteString(">=")
		case '≤':
			b.WriteString("<=")
		case '°':
			b.WriteString(" deg")
		case '\n', '\r', '\t':
			b.WriteByte(' ')
		default:
			if r >= 32 && r <= 126 {
				b.WriteRune(r)
			} else if r <= 255 && unicode.IsPrint(r) {
				b.WriteByte(byte(r))
			} else {
				b.WriteByte(' ')
			}
		}
	}
	return strings.TrimSpace(b.String())
}

func escapePDFString(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `(`, `\(`)
	s = strings.ReplaceAll(s, `)`, `\)`)
	return s
}

func wrapPDFText(s string, maxChars int) []string {
	clean := sanitizePDFText(s)
	if clean == "" {
		return []string{""}
	}
	words := strings.Fields(clean)
	if len(words) == 0 {
		return []string{""}
	}
	lines := make([]string, 0)
	cur := words[0]
	for _, w := range words[1:] {
		if len(cur)+1+len(w) <= maxChars {
			cur += " " + w
		} else {
			lines = append(lines, cur)
			cur = w
		}
	}
	lines = append(lines, cur)
	return lines
}

func (p *simplePDFBuilder) newPage() {
	if len(p.current) > 0 {
		p.pages = append(p.pages, p.current)
	}
	p.current = nil
	p.y = pdfTopY
}

func (p *simplePDFBuilder) addLine(text string, bold bool, size int, spaceAfter float64) {
	lineH := float64(size) * 1.38
	if p.y-lineH < pdfBotY {
		p.newPage()
	}
	p.current = append(p.current, pdfLine{
		text:  sanitizePDFText(text),
		bold:  bold,
		size:  size,
		space: spaceAfter,
	})
	p.y -= lineH + spaceAfter
}

func (p *simplePDFBuilder) addWrapped(text string, bold bool, size int, spaceAfter float64) {
	maxChars := 88
	if size >= 14 {
		maxChars = 62
	} else if size >= 11 {
		maxChars = 76
	} else if size <= 8 {
		maxChars = 108
	}
	lines := wrapPDFText(text, maxChars)
	for i, l := range lines {
		sp := 0.0
		if i == len(lines)-1 {
			sp = spaceAfter
		}
		p.addLine(l, bold, size, sp)
	}
}

func (p *simplePDFBuilder) addSection(title string) {
	if p.y-50 < pdfBotY {
		p.newPage()
	}
	p.addLine("", false, 6, 4)
	p.addLine(strings.ToUpper(title), true, 10, 3)
}

func (p *simplePDFBuilder) addDivider() {
	if p.y-10 < pdfBotY {
		p.newPage()
	}
	p.current = append(p.current, pdfLine{divider: true, size: 6, space: 4})
	p.y -= 10
}

func (p *simplePDFBuilder) bytes() []byte {
	if len(p.current) > 0 {
		p.pages = append(p.pages, p.current)
		p.current = nil
	}
	if len(p.pages) == 0 {
		p.pages = append(p.pages, []pdfLine{{text: "Ringkasan Si Kecil", bold: true, size: 14}})
	}

	var objs []string
	// Object 1: Catalog, Object 2: Pages, Object 3: Helvetica, Object 4: Helvetica-Bold
	pageCount := len(p.pages)
	kids := make([]string, 0, pageCount)
	for i := 0; i < pageCount; i++ {
		pageObjNum := 5 + i*2
		kids = append(kids, fmt.Sprintf("%d 0 R", pageObjNum))
	}
	objs = append(objs, "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
	objs = append(objs, fmt.Sprintf("2 0 obj\n<< /Type /Pages /Kids [ %s ] /Count %d >>\nendobj\n", strings.Join(kids, " "), pageCount))
	objs = append(objs, "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n")
	objs = append(objs, "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n")

	for i, pg := range p.pages {
		pageObjNum := 5 + i*2
		contentObjNum := 6 + i*2

		var stream bytes.Buffer
		y := pdfTopY
		for _, ln := range pg {
			if ln.divider {
				fmt.Fprintf(&stream, "q 0.80 0.84 0.86 RG 0.6 w %.1f %.1f m %.1f %.1f l S Q\n",
					pdfMarginX, y-4, pdfPageW-pdfMarginX, y-4)
				y -= 10
				continue
			}
			fontRef := "/F1"
			if ln.bold {
				fontRef = "/F2"
			}
			lineH := float64(ln.size) * 1.38
			if ln.text != "" {
				fmt.Fprintf(&stream, "BT %s %d Tf 1 0 0 1 %.1f %.1f Tm (%s) Tj ET\n",
					fontRef, ln.size, pdfMarginX, y-float64(ln.size), escapePDFString(ln.text))
			}
			y -= lineH + ln.space
		}
		// Footer page number
		prefix := p.footerPrefix
		if prefix == "" {
			prefix = "AyFa - Ringkasan Si Kecil untuk Konsultasi Dokter"
		}
		footer := fmt.Sprintf("%s | Halaman %d/%d", prefix, i+1, pageCount)
		fmt.Fprintf(&stream, "BT /F1 8 Tf 1 0 0 1 %.1f 26.0 Tm (%s) Tj ET\n", pdfMarginX, escapePDFString(footer))

		streamBytes := stream.Bytes()
		objs = append(objs, fmt.Sprintf("%d 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.0f %.0f] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents %d 0 R >>\nendobj\n",
			pageObjNum, pdfPageW, pdfPageH, contentObjNum))
		objs = append(objs, fmt.Sprintf("%d 0 obj\n<< /Length %d >>\nstream\n%sendstream\nendobj\n",
			contentObjNum, len(streamBytes), string(streamBytes)))
	}

	var out bytes.Buffer
	out.WriteString("%PDF-1.4\n")
	offsets := make([]int, len(objs)+1)
	for i, obj := range objs {
		offsets[i+1] = out.Len()
		out.WriteString(obj)
	}
	xrefOffset := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n", len(objs)+1)
	out.WriteString("0000000000 65535 f \n")
	for i := 1; i <= len(objs); i++ {
		fmt.Fprintf(&out, "%010d 00000 n \n", offsets[i])
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objs)+1, xrefOffset)
	return out.Bytes()
}

// BuildDoctorSummaryPDF compiles a printable A4 PDF summarizing child profile, growth, immunizations,
// MPASI new foods/allergies, health records, emergency contacts, and official reference sources.
func (s *ChildService) BuildDoctorSummaryPDF(ctx context.Context, familyID, childID string) ([]byte, string, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, "", err
	}
	fam, _ := s.store.GetFamily(ctx, familyID)
	growth, _ := s.store.ListGrowthRecords(ctx, familyID, childID, false)
	imms, _ := s.store.ListImmunizations(ctx, familyID, childID, false)
	meals, _ := s.store.ListChildMeals(ctx, familyID, childID, false)
	health, _ := s.store.ListChildHealthRecords(ctx, familyID, childID, false)
	ref := reference.GetSiKecilReference()

	pdf := newSimplePDFBuilder()
	pdf.addLine("RINGKASAN KESEHATAN & TUMBUH KEMBANG SI KECIL", true, 15, 2)
	famName := "Keluarga AyFa"
	if fam != nil && fam.Name != "" {
		famName = fam.Name
	}
	pdf.addLine(fmt.Sprintf("%s | Dicetak: %s", famName, time.Now().Format("02 Jan 2006 15:04")), false, 9, 4)
	pdf.addWrapped("Disclaimer: Dokumen ini adalah ringkasan catatan orang tua untuk dibawa ke dokter/posyandu. Aplikasi AyFa tidak mendiagnosis penyakit dan tidak menyarankan dosis obat.", false, 8, 6)

	// 1. Profil Anak
	pdf.addSection("1. Profil Si Kecil")
	genderLabel := "Belum diketahui"
	if ch.Gender == "L" {
		genderLabel = "Laki-laki"
	} else if ch.Gender == "P" {
		genderLabel = "Perempuan"
	}
	pdf.addWrapped(fmt.Sprintf("Nama: %s | Jenis Kelamin: %s | Mode: %s", ch.Name, genderLabel, ch.Mode), false, 9, 2)
	if ch.BirthDate != "" {
		pdf.addWrapped(fmt.Sprintf("Tanggal Lahir: %s | Perkiraan Usia: %.1f bulan", ch.BirthDate, computeAgeMonths(ch.BirthDate, time.Now().Format("2006-01-02"))), false, 9, 2)
	}
	if ch.BirthWeightGrams > 0 || ch.BirthLengthCm > 0 {
		pdf.addWrapped(fmt.Sprintf("Berat Lahir: %.2f kg | Panjang Lahir: %.1f cm", float64(ch.BirthWeightGrams)/1000.0, ch.BirthLengthCm), false, 9, 2)
	}
	if ch.BirthNotes != "" {
		pdf.addWrapped("Catatan Lahir: "+ch.BirthNotes, false, 9, 2)
	}

	// 2. Tumbuh Kembang WHO
	pdf.addSection("2. Riwayat Tumbuh Kembang (Referensi WHO 2006/2007)")
	if len(growth) == 0 {
		pdf.addLine("Belum ada catatan pengukuran tumbuh kembang.", false, 9, 2)
	} else {
		start := 0
		if len(growth) > 15 {
			start = len(growth) - 15
		}
		for _, r := range growth[start:] {
			parts := []string{fmt.Sprintf("%s (%.1f bln)", r.MeasuredAt, r.AgeMonths)}
			if r.WeightKg > 0 {
				parts = append(parts, fmt.Sprintf("BB %.2f kg", r.WeightKg))
			}
			if r.HeightCm > 0 {
				parts = append(parts, fmt.Sprintf("TB/PB %.1f cm", r.HeightCm))
			}
			if r.HeadCircumferenceCm > 0 {
				parts = append(parts, fmt.Sprintf("LK %.1f cm", r.HeadCircumferenceCm))
			}
			if r.Notes != "" {
				parts = append(parts, "Catatan: "+r.Notes)
			}
			pdf.addWrapped("- "+strings.Join(parts, " | "), false, 9, 1)
		}
	}

	// 3. Imunisasi
	pdf.addSection("3. Status Imunisasi (Referensi IDAI 2023/2024 & Kemenkes RI)")
	if len(imms) == 0 {
		pdf.addLine("Belum ada jadwal imunisasi yang dicatat.", false, 9, 2)
	} else {
		doneLines := make([]string, 0)
		pendingLines := make([]string, 0)
		for _, im := range imms {
			label := im.VaccineName
			if im.DoseLabel != "" {
				label += " (" + im.DoseLabel + ")"
			}
			if im.Status == "done" {
				info := label
				if im.GivenDate != "" {
					info += " - " + im.GivenDate
				}
				if im.Provider != "" {
					info += " (" + im.Provider + ")"
				}
				doneLines = append(doneLines, info)
			} else if im.Status == "pending" {
				info := fmt.Sprintf("%s - usia %d bln", label, im.RecommendedAgeMonths)
				if im.DueDate != "" {
					info += " (jadwal: " + im.DueDate + ")"
				}
				pendingLines = append(pendingLines, info)
			}
		}
		pdf.addLine(fmt.Sprintf("Selesai: %d vaksin", len(doneLines)), true, 9, 1)
		for _, l := range doneLines {
			pdf.addWrapped("- [OK] "+l, false, 9, 1)
		}
		pdf.addLine(fmt.Sprintf("Menunggu / Jadwal Berikutnya (maks. 12 terdekat dari %d):", len(pendingLines)), true, 9, 1)
		limit := len(pendingLines)
		if limit > 12 {
			limit = 12
		}
		for _, l := range pendingLines[:limit] {
			pdf.addWrapped("- [ ] "+l, false, 9, 1)
		}
	}

	// 4. MPASI & Catatan Makanan Baru / Alergi
	pdf.addSection("4. Catatan MPASI - Makanan Baru & Reaksi Alergi")
	newFoods := 0
	for _, m := range meals {
		if m.IsNewFood || (m.AllergyReaction != "" && m.AllergyReaction != "none") {
			newFoods++
			line := fmt.Sprintf("%s: %s", m.Date, m.Title)
			if m.NewFoodName != "" {
				line += " (Bahan baru: " + m.NewFoodName + ")"
			}
			if m.AllergyReaction != "" && m.AllergyReaction != "none" {
				line += fmt.Sprintf(" [REAKSI: %s", strings.ToUpper(m.AllergyReaction))
				if m.AllergyNotes != "" {
					line += " - " + m.AllergyNotes
				}
				line += "]"
			} else {
				line += " [Tidak ada reaksi]"
			}
			pdf.addWrapped("- "+line, false, 9, 1)
		}
	}
	if newFoods == 0 {
		pdf.addLine("Belum ada catatan makanan baru atau reaksi alergi MPASI.", false, 9, 2)
	}

	// 5. Riwayat Sakit & Kunjungan Dokter
	pdf.addSection("5. Riwayat Sakit & Kunjungan Dokter")
	if len(health) == 0 {
		pdf.addLine("Belum ada riwayat sakit atau kunjungan dokter.", false, 9, 2)
	} else {
		limit := len(health)
		if limit > 15 {
			limit = 15
		}
		for _, hr := range health[:limit] {
			parts := []string{fmt.Sprintf("%s [%s] %s", hr.Date, strings.ReplaceAll(hr.Kind, "_", " "), hr.Title)}
			if hr.Symptoms != "" {
				parts = append(parts, "Gejala: "+hr.Symptoms)
			}
			if hr.ProviderName != "" || hr.Clinic != "" {
				parts = append(parts, strings.TrimSpace(hr.ProviderName+" "+hr.Clinic))
			}
			if hr.Notes != "" {
				parts = append(parts, hr.Notes)
			}
			pdf.addWrapped("- "+strings.Join(parts, " | "), false, 9, 1)
		}
	}

	// 6. Kontak Darurat
	if len(ch.EmergencyContacts) > 0 {
		pdf.addSection("6. Kontak Darurat Anak")
		for _, ec := range ch.EmergencyContacts {
			pdf.addWrapped(fmt.Sprintf("- %s (%s) - Telp: %s %s", ec.Name, ec.Role, ec.Phone, ec.Address), false, 9, 1)
		}
	}

	// 7. Sumber Referensi
	pdf.addSection("7. Sumber Referensi Resmi")
	pdf.addWrapped("- Pertumbuhan: "+ref.WHOGrowth.Source+" (verifikasi "+ref.WHOGrowth.VerifiedDate+")", false, 8, 1)
	pdf.addWrapped("- Imunisasi: "+ref.Immunization.Source+" (verifikasi "+ref.Immunization.VerifiedDate+")", false, 8, 1)
	pdf.addWrapped("- MPASI: "+ref.MPASI.Source+" (verifikasi "+ref.MPASI.VerifiedDate+")", false, 8, 1)

	slug := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(ch.Name), " ", "-"))
	if slug == "" {
		slug = ch.ID
	}
	filename := fmt.Sprintf("ringkasan-dokter-%s.pdf", slug)
	return pdf.bytes(), filename, nil
}
