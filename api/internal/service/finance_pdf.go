package service

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"ayfa-api/internal/version"
)

var idMonthNames = [...]string{
	"",
	"Januari",
	"Februari",
	"Maret",
	"April",
	"Mei",
	"Juni",
	"Juli",
	"Agustus",
	"September",
	"Oktober",
	"November",
	"Desember",
}

func formatMonthLabelID(month string) string {
	t, err := time.Parse("2006-01", strings.TrimSpace(month))
	if err != nil {
		return month
	}
	m := int(t.Month())
	if m < 1 || m > 12 {
		return month
	}
	return fmt.Sprintf("%s %d", idMonthNames[m], t.Year())
}

func formatSignedAdvisorIDR(amount int64) string {
	if amount > 0 {
		return "+" + formatAdvisorIDR(amount)
	}
	return formatAdvisorIDR(amount)
}

func severityLabelID(severity string) string {
	switch severity {
	case "positive":
		return "BAGUS"
	case "warning":
		return "PERHATIAN"
	case "danger":
		return "PENTING"
	default:
		return "INFO"
	}
}

func walletTypeLabelID(t string) string {
	switch strings.ToLower(t) {
	case "cash":
		return "Tunai"
	case "bank":
		return "Bank"
	case "ewallet":
		return "E-Wallet"
	case "investment":
		return "Investasi"
	case "credit":
		return "Kartu Kredit"
	default:
		return t
	}
}

// BuildMonthlyReportPDF compiles a printable A4 monthly financial review PDF
// combining cashflow summary, health score, family vs business books, category
// breakdown, budgets, goals, insights, cached AI summary, and couple review notes.
func (s *ToolsService) BuildMonthlyReportPDF(ctx context.Context, familyID, month string) ([]byte, string, error) {
	month = strings.TrimSpace(month)
	if month == "" {
		month = time.Now().Format("2006-01")
	}
	if _, err := time.Parse("2006-01", month); err != nil {
		return nil, "", fmt.Errorf("format bulan tidak valid (gunakan YYYY-MM)")
	}

	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, "", err
	}
	dash, err := s.finance.ComputeDashboard(ctx, familyID, month)
	if err != nil {
		return nil, "", err
	}
	rep, err := s.finance.ComputeReports(ctx, familyID, month)
	if err != nil {
		return nil, "", err
	}
	advice, err := s.ComputeFinancialAdvice(ctx, familyID, month)
	if err != nil {
		return nil, "", err
	}
	wallets, _ := s.store.ListWallets(ctx, familyID, false)

	tzName := "Asia/Jakarta"
	famName := "Keluarga AyFa"
	if fam != nil {
		if strings.TrimSpace(fam.Name) != "" {
			famName = strings.TrimSpace(fam.Name)
		}
		if strings.TrimSpace(fam.Timezone) != "" {
			tzName = strings.TrimSpace(fam.Timezone)
		}
	}
	now := time.Now()
	tzLabel := tzName
	if loc, lerr := time.LoadLocation(tzName); lerr == nil {
		now = now.In(loc)
		tzLabel = now.Format("MST")
	}

	monthLabel := formatMonthLabelID(month)
	footerPrefix := fmt.Sprintf("AyFa v%s - Laporan Keuangan Bulanan (%s)", version.Version, monthLabel)
	pdf := newSimplePDFBuilderWithFooter(footerPrefix)

	// Header
	pdf.addLine("LAPORAN KEUANGAN BULANAN KELUARGA", true, 15, 2)
	pdf.addWrapped(fmt.Sprintf("%s | Periode: %s (%s)", famName, monthLabel, month), true, 10, 2)
	pdf.addLine(fmt.Sprintf("Dicetak: %s %s | AyFa v%s", now.Format("02 Jan 2006 15:04"), tzLabel, version.Version), false, 8, 2)
	pdf.addWrapped("Catatan: Transfer antar-wallet tidak dihitung sebagai pemasukan atau pengeluaran.", false, 8, 4)
	pdf.addDivider()

	// 1. Ringkasan Arus Kas & Posisi Saldo
	pdf.addSection("1. Ringkasan Arus Kas & Posisi Saldo")
	pdf.addWrapped(fmt.Sprintf("Pemasukan Bulan Ini: %s | Pengeluaran: %s",
		formatAdvisorIDR(dash.MonthlySummary.TotalIncome),
		formatAdvisorIDR(dash.MonthlySummary.TotalExpense)), true, 9, 1)
	pdf.addWrapped(fmt.Sprintf("Arus Kas Bersih: %s | Total Transaksi: %d",
		formatSignedAdvisorIDR(dash.MonthlySummary.NetCashflow),
		advice.Metrics.TxCount), false, 9, 2)
	pdf.addWrapped(fmt.Sprintf("Uang Bebas Bulan Ini: %s | Saldo Likuid: %s",
		formatAdvisorIDR(dash.FreeCash),
		formatAdvisorIDR(dash.LiquidBalance)), false, 9, 1)
	pdf.addWrapped(fmt.Sprintf("Total Saldo Semua Wallet: %s | Kekayaan Bersih: %s",
		formatAdvisorIDR(rep.NetWorth.TotalWalletBalance),
		formatAdvisorIDR(rep.NetWorth.NetWorth)), false, 9, 1)
	pdf.addWrapped(fmt.Sprintf("Tagihan Belum Dibayar: %s | Cicilan Belum Dibayar: %s | Sisa Alokasi Tabungan: %s",
		formatAdvisorIDR(dash.UnpaidBills),
		formatAdvisorIDR(dash.UnpaidInstallments),
		formatAdvisorIDR(dash.RemainingSavingsAllocation)), false, 9, 2)

	if len(wallets) > 0 {
		pdf.addLine("Daftar Wallet Aktif:", true, 9, 1)
		limit := len(wallets)
		if limit > 10 {
			limit = 10
		}
		for _, w := range wallets[:limit] {
			pdf.addWrapped(fmt.Sprintf("- %s (%s): %s", w.Name, walletTypeLabelID(w.Type), formatAdvisorIDR(w.BalanceIDR)), false, 9, 1)
		}
		if len(wallets) > 10 {
			pdf.addLine(fmt.Sprintf("... dan %d wallet lainnya.", len(wallets)-10), false, 8, 1)
		}
	}
	pdf.addDivider()

	// 2. Skor Kesehatan Keuangan
	pdf.addSection("2. Skor Kesehatan Keuangan")
	m := advice.Metrics
	pdf.addWrapped(fmt.Sprintf("Skor Kesehatan: %d/100 (%s)", m.HealthScore, m.HealthGrade), true, 10, 2)
	pdf.addWrapped(fmt.Sprintf("Rasio Tabungan: %.1f%% | Dana Darurat: ~%.1f bln | Beban Tagihan & Cicilan: %.1f%%",
		m.SavingsRatePct, m.EmergencyMonths, m.ObligationRatioPct), false, 9, 1)
	pdf.addWrapped(fmt.Sprintf("Rata-rata Belanja Harian: %s/hari | Proyeksi Pengeluaran Akhir Bulan: %s",
		formatAdvisorIDR(m.DailyBurnRate), formatAdvisorIDR(m.ProjectedMonthEndExpense)), false, 9, 2)
	for _, b := range m.ScoreBreakdown {
		pdf.addWrapped(fmt.Sprintf("- %s: %d/%d - %s", b.Label, b.Score, b.MaxScore, b.Summary), false, 9, 1)
	}
	pdf.addDivider()

	// 3. Perbandingan Buku Keluarga vs Usaha & Alokasi
	pdf.addSection("3. Perbandingan Buku Keluarga vs Usaha & Alokasi")
	for _, b := range rep.ByBook {
		label := "Buku Keluarga"
		if b.Book == "usaha" {
			label = "Buku Usaha"
		}
		pdf.addWrapped(fmt.Sprintf("- %s: Masuk %s | Keluar %s | Selisih %s",
			label, formatAdvisorIDR(b.Income), formatAdvisorIDR(b.Expense), formatSignedAdvisorIDR(b.Net)), false, 9, 1)
	}
	a := rep.Allocation
	pdf.addLine("Realisasi Alokasi Anggaran:", true, 9, 1)
	pdf.addWrapped(fmt.Sprintf("- Kebutuhan (%d%%): %s / target %s", a.NeedsPct, formatAdvisorIDR(a.NeedsActual), formatAdvisorIDR(a.NeedsTarget)), false, 9, 1)
	pdf.addWrapped(fmt.Sprintf("- Keinginan (%d%%): %s / target %s", a.WantsPct, formatAdvisorIDR(a.WantsActual), formatAdvisorIDR(a.WantsTarget)), false, 9, 1)
	pdf.addWrapped(fmt.Sprintf("- Tabungan (%d%%): %s / target %s", a.SavingsPct, formatAdvisorIDR(a.SavingsActual), formatAdvisorIDR(a.SavingsTarget)), false, 9, 1)
	pdf.addDivider()

	// 4. Pengeluaran per Kategori, Lonjakan & Anggaran
	pdf.addSection("4. Pengeluaran per Kategori, Lonjakan & Anggaran")
	if len(rep.ByCategory) == 0 {
		pdf.addLine("Belum ada pengeluaran tercatat pada periode ini.", false, 9, 2)
	} else {
		cats := make([]CategoryTotal, len(rep.ByCategory))
		copy(cats, rep.ByCategory)
		sort.Slice(cats, func(i, j int) bool {
			return cats[i].Total > cats[j].Total
		})
		totalExp := dash.MonthlySummary.TotalExpense
		limit := len(cats)
		if limit > 15 {
			limit = 15
		}
		for _, c := range cats[:limit] {
			pctStr := ""
			if totalExp > 0 {
				pct := float64(c.Total) * 100.0 / float64(totalExp)
				pctStr = fmt.Sprintf(" (%.1f%% dari pengeluaran)", pct)
			}
			pdf.addWrapped(fmt.Sprintf("- %s: %s%s", c.Category, formatAdvisorIDR(c.Total), pctStr), false, 9, 1)
		}
		if len(cats) > 15 {
			pdf.addLine(fmt.Sprintf("... dan %d kategori lainnya.", len(cats)-15), false, 8, 1)
		}
	}

	if len(m.TopCategorySpikes) > 0 {
		pdf.addLine("Lonjakan Dibanding Bulan Lalu:", true, 9, 1)
		for _, sp := range m.TopCategorySpikes {
			pdf.addWrapped(fmt.Sprintf("- %s: %s (bulan lalu %s, +%d%%)",
				sp.Category, formatAdvisorIDR(sp.Current), formatAdvisorIDR(sp.Previous), sp.DeltaPct), false, 9, 1)
		}
	}

	if len(rep.BudgetStatuses) > 0 {
		pdf.addLine("Status Anggaran:", true, 9, 1)
		for _, bs := range rep.BudgetStatuses {
			pct := int64(0)
			if bs.Budget.LimitAmount > 0 {
				pct = (bs.Spent * 100) / bs.Budget.LimitAmount
			}
			status := "Aman"
			if bs.Budget.LimitAmount > 0 && bs.Spent > bs.Budget.LimitAmount {
				status = "Melebihi Batas"
			} else if bs.Budget.LimitAmount > 0 && pct >= 80 {
				status = "Mendekati Batas"
			}
			pdf.addWrapped(fmt.Sprintf("- %s: %s / %s (%d%%) [%s]",
				bs.Budget.Category, formatAdvisorIDR(bs.Spent), formatAdvisorIDR(bs.Budget.LimitAmount), pct, status), false, 9, 1)
		}
	}
	pdf.addDivider()

	// 5. Progres Goal Keluarga
	pdf.addSection("5. Progres Goal Keluarga")
	if len(dash.Goals) == 0 {
		pdf.addLine("Belum ada goal keluarga yang aktif.", false, 9, 2)
	} else {
		for _, g := range dash.Goals {
			est := g.EstimatedDoneDate
			if est == "" {
				est = "-"
			}
			pdf.addWrapped(fmt.Sprintf("- %s: %s / %s (%d%%) | Target/bln: %s | Estimasi: %s",
				g.Name,
				formatAdvisorIDR(g.CurrentAmount),
				formatAdvisorIDR(g.TargetAmount),
				g.ProgressPct,
				formatAdvisorIDR(g.MonthlyTarget),
				est), false, 9, 1)
		}
	}
	pdf.addDivider()

	// 6. Temuan Utama & Saran Review Berdua
	pdf.addSection("6. Temuan Utama & Saran Review Berdua")
	if len(advice.RuleInsights) == 0 {
		pdf.addLine("Belum ada temuan khusus pada periode ini.", false, 9, 2)
	} else {
		for _, ins := range advice.RuleInsights {
			pdf.addWrapped(fmt.Sprintf("- [%s] %s: %s", severityLabelID(ins.Severity), ins.Title, ins.Detail), false, 9, 1)
			if strings.TrimSpace(ins.ActionHint) != "" {
				pdf.addWrapped("  Saran: "+ins.ActionHint, false, 8, 1)
			}
		}
	}

	if advice.AI != nil {
		pdf.addLine("", false, 4, 2)
		modelLabel := advice.AI.Model
		if strings.TrimSpace(modelLabel) == "" {
			modelLabel = "Gemini AI"
		}
		pdf.addLine(fmt.Sprintf("Ringkasan Analisis AI (%s):", modelLabel), true, 9, 1)
		if strings.TrimSpace(advice.AI.Headline) != "" {
			pdf.addWrapped(advice.AI.Headline, true, 9, 1)
		}
		for _, ap := range advice.AI.ActionPlan {
			pdf.addWrapped("- "+ap, false, 9, 1)
		}
		if strings.TrimSpace(advice.AI.CouplePrompt) != "" {
			pdf.addWrapped("Topik Diskusi Berdua: "+advice.AI.CouplePrompt, false, 9, 2)
		}
	}

	pdf.addDivider()
	pdf.addLine("CATATAN EVALUASI BERDUA", true, 9, 2)
	pdf.addLine("1. _______________________________________________________________", false, 9, 6)
	pdf.addLine("2. _______________________________________________________________", false, 9, 6)
	pdf.addLine("3. _______________________________________________________________", false, 9, 6)
	pdf.addWrapped(advice.Disclaimer, false, 8, 2)

	filename := fmt.Sprintf("laporan-keuangan-%s.pdf", month)
	return pdf.bytes(), filename, nil
}
