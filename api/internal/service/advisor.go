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
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

const (
	advisorCacheTTL          = 24 * time.Hour
	advisorSmallSpendLimit   = int64(50000)
	advisorSmallSpendMinCnt  = 5
	advisorDisclaimerID      = "Saran ini merupakan panduan refleksi berdasarkan catatan transaksi AyFa Anda sendiri, bukan nasihat keuangan profesional, investasi, atau hukum."
)

type cachedAIAdvice struct {
	content   AIAdvisorContent
	expiresAt time.Time
}

type AdvisorScoreBreakdown struct {
	Key      string `json:"key"`
	Label    string `json:"label"`
	Score    int    `json:"score"`
	MaxScore int    `json:"maxScore"`
	Status   string `json:"status"` // good | ok | warn | danger
	Summary  string `json:"summary"`
}

type AdvisorCategoryDelta struct {
	Category string `json:"category"`
	Current  int64  `json:"current"`
	Previous int64  `json:"previous"`
	Delta    int64  `json:"delta"`
	DeltaPct int    `json:"deltaPct"`
}

type AdvisorSmallSpend struct {
	Count       int    `json:"count"`
	Total       int64  `json:"total"`
	TopCategory string `json:"topCategory"`
	Threshold   int64  `json:"threshold"`
}

type AdvisorGoalPace struct {
	GoalID          string `json:"goalId"`
	Name            string `json:"name"`
	ProgressPct     int64  `json:"progressPct"`
	Remaining       int64  `json:"remaining"`
	MonthlyNeed     int64  `json:"monthlyNeed"`
	EstimatedMonths int64  `json:"estimatedMonths"`
}

type AdvisorInsightItem struct {
	Severity   string `json:"severity"` // positive | info | warning | danger
	Title      string `json:"title"`
	Detail     string `json:"detail"`
	ActionHint string `json:"actionHint,omitempty"`
}

type FinancialAdviceMetrics struct {
	Month                    string                  `json:"month"`
	PrevMonth                string                  `json:"prevMonth"`
	TxCount                  int                     `json:"txCount"`
	Income                   int64                   `json:"income"`
	Expense                  int64                   `json:"expense"`
	NetCashflow              int64                   `json:"netCashflow"`
	PrevIncome               int64                   `json:"prevIncome"`
	PrevExpense              int64                   `json:"prevExpense"`
	FreeCash                 int64                   `json:"freeCash"`
	LiquidBalance            int64                   `json:"liquidBalance"`
	UnpaidBills              int64                   `json:"unpaidBills"`
	MonthlyDebtObligation    int64                   `json:"monthlyDebtObligation"`
	SavingsRatePct           float64                 `json:"savingsRatePct"`
	ExpenseRatioPct          float64                 `json:"expenseRatioPct"`
	ObligationRatioPct       float64                 `json:"obligationRatioPct"`
	EmergencyMonths          float64                 `json:"emergencyMonths"`
	DailyBurnRate            int64                   `json:"dailyBurnRate"`
	ProjectedMonthEndExpense int64                   `json:"projectedMonthEndExpense"`
	HealthScore              int                     `json:"healthScore"`
	HealthGrade              string                  `json:"healthGrade"`
	ScoreBreakdown           []AdvisorScoreBreakdown `json:"scoreBreakdown"`
	TopCategorySpikes        []AdvisorCategoryDelta  `json:"topCategorySpikes"`
	OverBudgetCategories     []string                `json:"overBudgetCategories"`
	NearBudgetCategories     []string                `json:"nearBudgetCategories"`
	SmallFrequentSpend       *AdvisorSmallSpend      `json:"smallFrequentSpend,omitempty"`
	GoalPaces                []AdvisorGoalPace       `json:"goalPaces"`
	DataFingerprint          string                  `json:"dataFingerprint"`
}

type AIAdvisorContent struct {
	Headline     string   `json:"headline"`
	Strengths    []string `json:"strengths"`
	Warnings     []string `json:"warnings"`
	ActionPlan   []string `json:"actionPlan"`
	CouplePrompt string   `json:"couplePrompt"`
	Model        string   `json:"model"`
	GeneratedAt  string   `json:"generatedAt"`
	FromCache    bool     `json:"fromCache"`
	Fallback     bool     `json:"fallback"`
}

type FinancialAdviceResponse struct {
	Metrics      FinancialAdviceMetrics `json:"metrics"`
	RuleInsights []AdvisorInsightItem   `json:"ruleInsights"`
	AI           *AIAdvisorContent      `json:"ai,omitempty"`
	AIEnabled    bool                   `json:"aiEnabled"`
	Disclaimer   string                 `json:"disclaimer"`
}

func formatAdvisorIDR(amount int64) string {
	neg := amount < 0
	if neg {
		amount = -amount
	}
	s := fmt.Sprintf("%d", amount)
	var b strings.Builder
	for i, ch := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(ch)
	}
	if neg {
		return "-Rp " + b.String()
	}
	return "Rp " + b.String()
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func prevMonthKey(month string) string {
	t, err := time.Parse("2006-01", month)
	if err != nil {
		return time.Now().AddDate(0, -1, 0).Format("2006-01")
	}
	return t.AddDate(0, -1, 0).Format("2006-01")
}

func daysElapsedAndTotal(month string, now time.Time) (int, int) {
	t, err := time.Parse("2006-01", month)
	if err != nil {
		return 1, 30
	}
	next := t.AddDate(0, 1, 0)
	daysInMonth := int(next.Sub(t).Hours() / 24)
	if daysInMonth < 28 {
		daysInMonth = 30
	}
	nowMonth := now.Format("2006-01")
	if month < nowMonth {
		return daysInMonth, daysInMonth
	}
	if month > nowMonth {
		return 1, daysInMonth
	}
	d := now.Day()
	if d < 1 {
		d = 1
	}
	if d > daysInMonth {
		d = daysInMonth
	}
	return d, daysInMonth
}

func (s *ToolsService) ComputeFinancialAdvice(ctx context.Context, familyID, month string) (*FinancialAdviceResponse, error) {
	month = strings.TrimSpace(month)
	if _, err := time.Parse("2006-01", month); err != nil {
		month = time.Now().Format("2006-01")
	}
	prevMonth := prevMonthKey(month)

	dash, err := s.finance.ComputeDashboard(ctx, familyID, month)
	if err != nil {
		return nil, err
	}
	rep, err := s.finance.ComputeReports(ctx, familyID, month)
	if err != nil {
		return nil, err
	}
	txs, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	debts, err := s.store.ListDebts(ctx, familyID, false)
	if err != nil {
		return nil, err
	}

	curCat := make(map[string]int64)
	prevCat := make(map[string]int64)
	smallCatCnt := make(map[string]int)
	var prevIncome, prevExpense int64
	var smallCnt int
	var smallTotal int64
	var txCount int

	for _, tx := range txs {
		if tx.Type == "transfer" {
			continue
		}
		if strings.HasPrefix(tx.Date, month) {
			txCount++
			if tx.Type == "expense" {
				curCat[tx.Category] += tx.AmountIDR
				if tx.AmountIDR > 0 && tx.AmountIDR <= advisorSmallSpendLimit {
					smallCnt++
					smallTotal += tx.AmountIDR
					smallCatCnt[tx.Category]++
				}
			}
		} else if strings.HasPrefix(tx.Date, prevMonth) {
			if tx.Type == "income" {
				prevIncome += tx.AmountIDR
			} else if tx.Type == "expense" {
				prevExpense += tx.AmountIDR
				prevCat[tx.Category] += tx.AmountIDR
			}
		}
	}

	var monthlyDebtObligation int64
	for _, d := range debts {
		if d.Direction == "owe" && d.RemainingAmount > 0 && d.MonthlyInstallment > 0 {
			monthlyDebtObligation += d.MonthlyInstallment
		}
	}

	income := rep.MonthlySummary.TotalIncome
	expense := rep.MonthlySummary.TotalExpense
	net := income - expense

	var savingsRate, expenseRatio, obligationRatio float64
	if income > 0 {
		savingsRate = round1(float64(net) * 100.0 / float64(income))
		expenseRatio = round1(float64(expense) * 100.0 / float64(income))
		obligationRatio = round1(float64(dash.UnpaidBills+monthlyDebtObligation) * 100.0 / float64(income))
	}

	// Emergency fund months based on current or previous month expense (whichever higher/available).
	avgMonthlyExp := expense
	if prevExpense > 0 && expense > 0 {
		avgMonthlyExp = (expense + prevExpense) / 2
	} else if prevExpense > 0 {
		avgMonthlyExp = prevExpense
	}
	var emergencyMonths float64
	if avgMonthlyExp > 0 && dash.LiquidBalance > 0 {
		emergencyMonths = round1(float64(dash.LiquidBalance) / float64(avgMonthlyExp))
	}

	elapsed, totalDays := daysElapsedAndTotal(month, time.Now())
	var dailyBurn, projectedExp int64
	if expense > 0 && elapsed > 0 {
		dailyBurn = expense / int64(elapsed)
		projectedExp = dailyBurn * int64(totalDays)
	}

	// Month-over-month category spikes (delta >= Rp 100.000 & >= 20%)
	spikes := make([]AdvisorCategoryDelta, 0)
	for cat, cur := range curCat {
		prev := prevCat[cat]
		if prev <= 0 {
			continue
		}
		delta := cur - prev
		pct := int(math.Round(float64(delta) * 100.0 / float64(prev)))
		if delta >= 100000 && pct >= 20 {
			spikes = append(spikes, AdvisorCategoryDelta{
				Category: cat,
				Current:  cur,
				Previous: prev,
				Delta:    delta,
				DeltaPct: pct,
			})
		}
	}
	sort.Slice(spikes, func(i, j int) bool { return spikes[i].Delta > spikes[j].Delta })
	if len(spikes) > 4 {
		spikes = spikes[:4]
	}

	// Budget checks
	overBudgets := make([]string, 0)
	nearBudgets := make([]string, 0)
	for _, bs := range rep.BudgetStatuses {
		if bs.Budget.LimitAmount <= 0 {
			continue
		}
		pct := float64(bs.Spent) * 100.0 / float64(bs.Budget.LimitAmount)
		if pct > 100 {
			overBudgets = append(overBudgets, bs.Budget.Category)
		} else if pct >= 80 {
			nearBudgets = append(nearBudgets, bs.Budget.Category)
		}
	}

	// Small frequent spends
	var smallSpend *AdvisorSmallSpend
	if smallCnt >= advisorSmallSpendMinCnt {
		topCat := ""
		topN := 0
		for c, n := range smallCatCnt {
			if n > topN {
				topN = n
				topCat = c
			}
		}
		smallSpend = &AdvisorSmallSpend{
			Count:       smallCnt,
			Total:       smallTotal,
			TopCategory: topCat,
			Threshold:   advisorSmallSpendLimit,
		}
	}

	// Goal pace summary
	goalPaces := make([]AdvisorGoalPace, 0, len(dash.Goals))
	for _, g := range dash.Goals {
		rem := g.TargetAmount - g.CurrentAmount
		if rem < 0 {
			rem = 0
		}
		goalPaces = append(goalPaces, AdvisorGoalPace{
			GoalID:          g.ID,
			Name:            g.Name,
			ProgressPct:     g.ProgressPct,
			Remaining:       rem,
			MonthlyNeed:     g.MonthlyTarget,
			EstimatedMonths: g.EstimatedMonths,
		})
	}
	if len(goalPaces) > 5 {
		goalPaces = goalPaces[:5]
	}

	// 5-Pillar Financial Health Score (0..100, 20 pts each)
	breakdown := make([]AdvisorScoreBreakdown, 0, 5)

	// 1. Savings Rate
	s1 := 10
	st1 := "ok"
	sum1 := "Belum ada pemasukan tercatat bulan ini."
	if income > 0 {
		switch {
		case savingsRate >= 20:
			s1, st1 = 20, "good"
			sum1 = fmt.Sprintf("Rasio tabungan sangat baik (%.1f%% dari pemasukan).", savingsRate)
		case savingsRate >= 10:
			s1, st1 = 15, "ok"
			sum1 = fmt.Sprintf("Surplus cukup baik (%.1f%%). Target ideal ≥20%%.", savingsRate)
		case savingsRate >= 0:
			s1, st1 = 10, "warn"
			sum1 = fmt.Sprintf("Sisa kas tipis (%.1f%%). Sisihkan tabungan di awal bulan.", savingsRate)
		default:
			s1, st1 = 3, "danger"
			sum1 = fmt.Sprintf("Arus kas defisit (%.1f%%). Pengeluaran melebihi pemasukan.", savingsRate)
		}
	}
	breakdown = append(breakdown, AdvisorScoreBreakdown{Key: "savingsRate", Label: "Rasio Tabungan", Score: s1, MaxScore: 20, Status: st1, Summary: sum1})

	// 2. Budget Adherence
	s2 := 12
	st2 := "ok"
	sum2 := "Belum ada anggaran kategori bulan ini."
	if len(rep.BudgetStatuses) > 0 {
		s2 = 20 - len(overBudgets)*6 - len(nearBudgets)*2
		if s2 < 4 {
			s2 = 4
		}
		if len(overBudgets) == 0 && len(nearBudgets) == 0 {
			st2 = "good"
			sum2 = fmt.Sprintf("Seluruh %d anggaran kategori masih aman (<80%%).", len(rep.BudgetStatuses))
		} else if len(overBudgets) == 0 {
			st2 = "warn"
			sum2 = fmt.Sprintf("%d kategori mendekati batas anggaran.", len(nearBudgets))
		} else {
			st2 = "danger"
			sum2 = fmt.Sprintf("%d kategori melewati batas: %s.", len(overBudgets), strings.Join(overBudgets, ", "))
		}
	}
	breakdown = append(breakdown, AdvisorScoreBreakdown{Key: "budgetAdherence", Label: "Kepatuhan Anggaran", Score: s2, MaxScore: 20, Status: st2, Summary: sum2})

	// 3. Debt & Bill Burden
	s3 := 14
	st3 := "ok"
	sum3 := "Tidak ada pemasukan untuk menghitung rasio beban."
	if income > 0 {
		switch {
		case obligationRatio <= 15:
			s3, st3 = 20, "good"
			sum3 = fmt.Sprintf("Beban tagihan & cicilan sangat ringan (%.1f%%).", obligationRatio)
		case obligationRatio <= 30:
			s3, st3 = 15, "ok"
			sum3 = fmt.Sprintf("Beban tagihan & cicilan dalam batas aman (%.1f%%).", obligationRatio)
		case obligationRatio <= 45:
			s3, st3 = 9, "warn"
			sum3 = fmt.Sprintf("Beban tagihan & cicilan mulai berat (%.1f%%, ideal ≤30%%).", obligationRatio)
		default:
			s3, st3 = 4, "danger"
			sum3 = fmt.Sprintf("Beban tagihan & cicilan tinggi (%.1f%%). Hindari utang baru.", obligationRatio)
		}
	}
	breakdown = append(breakdown, AdvisorScoreBreakdown{Key: "debtBurden", Label: "Beban Tagihan & Cicilan", Score: s3, MaxScore: 20, Status: st3, Summary: sum3})

	// 4. Emergency Fund Liquidity
	s4 := 8
	st4 := "warn"
	sum4 := "Saldo likuid belum mencukupi 1 bulan pengeluaran."
	if avgMonthlyExp == 0 && dash.LiquidBalance > 0 {
		s4, st4 = 16, "good"
		sum4 = "Saldo likuid tersedia; catat pengeluaran rutin untuk ukur durasi dana darurat."
	} else if emergencyMonths >= 6 {
		s4, st4 = 20, "good"
		sum4 = fmt.Sprintf("Dana darurat kuat (±%.1f bulan pengeluaran).", emergencyMonths)
	} else if emergencyMonths >= 3 {
		s4, st4 = 15, "ok"
		sum4 = fmt.Sprintf("Dana darurat cukup (±%.1f bulan). Ideal 6 bulan untuk keluarga.", emergencyMonths)
	} else if emergencyMonths >= 1 {
		s4, st4 = 10, "warn"
		sum4 = fmt.Sprintf("Dana darurat tipis (±%.1f bulan). Prioritaskan menambah kas likuid.", emergencyMonths)
	} else if avgMonthlyExp == 0 {
		s4, st4 = 10, "ok"
		sum4 = "Belum cukup riwayat pengeluaran untuk menilai dana darurat."
	}
	breakdown = append(breakdown, AdvisorScoreBreakdown{Key: "emergencyFund", Label: "Dana Darurat", Score: s4, MaxScore: 20, Status: st4, Summary: sum4})

	// 5. Free Cash Status
	s5 := 10
	st5 := "ok"
	sum5 := "Uang bebas berada di titik impas."
	if dash.FreeCash < 0 {
		s5, st5 = 3, "danger"
		sum5 = fmt.Sprintf("Uang bebas defisit %s setelah kewajiban & target tabungan.", formatAdvisorIDR(dash.FreeCash))
	} else if income > 0 && float64(dash.FreeCash) >= float64(income)*0.15 {
		s5, st5 = 20, "good"
		sum5 = fmt.Sprintf("Uang bebas longgar (%s).", formatAdvisorIDR(dash.FreeCash))
	} else if dash.FreeCash > 0 {
		s5, st5 = 15, "ok"
		sum5 = fmt.Sprintf("Uang bebas masih positif (%s).", formatAdvisorIDR(dash.FreeCash))
	}
	breakdown = append(breakdown, AdvisorScoreBreakdown{Key: "freeCashStatus", Label: "Uang Bebas Bulan Ini", Score: s5, MaxScore: 20, Status: st5, Summary: sum5})

	totalScore := s1 + s2 + s3 + s4 + s5
	grade := "Waspada"
	switch {
	case totalScore >= 80:
		grade = "Sehat"
	case totalScore >= 65:
		grade = "Cukup Baik"
	case totalScore >= 45:
		grade = "Perlu Perhatian"
	}

	// Build fingerprint for caching Gemini advice safely
	fpRaw := fmt.Sprintf("%s|%s|%d|%d|%d|%d|%d|%d|%s|%d",
		familyID, month, txCount, income, expense, dash.FreeCash, dash.LiquidBalance,
		len(overBudgets), strings.Join(overBudgets, ","), len(goalPaces))
	fpSum := sha256.Sum256([]byte(fpRaw))
	fingerprint := hex.EncodeToString(fpSum[:8])

	metrics := FinancialAdviceMetrics{
		Month:                    month,
		PrevMonth:                prevMonth,
		TxCount:                  txCount,
		Income:                   income,
		Expense:                  expense,
		NetCashflow:              net,
		PrevIncome:               prevIncome,
		PrevExpense:              prevExpense,
		FreeCash:                 dash.FreeCash,
		LiquidBalance:            dash.LiquidBalance,
		UnpaidBills:              dash.UnpaidBills,
		MonthlyDebtObligation:    monthlyDebtObligation,
		SavingsRatePct:           savingsRate,
		ExpenseRatioPct:          expenseRatio,
		ObligationRatioPct:       obligationRatio,
		EmergencyMonths:          emergencyMonths,
		DailyBurnRate:            dailyBurn,
		ProjectedMonthEndExpense: projectedExp,
		HealthScore:              totalScore,
		HealthGrade:              grade,
		ScoreBreakdown:           breakdown,
		TopCategorySpikes:        spikes,
		OverBudgetCategories:     overBudgets,
		NearBudgetCategories:     nearBudgets,
		SmallFrequentSpend:       smallSpend,
		GoalPaces:                goalPaces,
		DataFingerprint:          fingerprint,
	}

	rules := buildDeterministicInsights(metrics)

	resp := &FinancialAdviceResponse{
		Metrics:      metrics,
		RuleInsights: rules,
		AIEnabled:    s.advisorLLM != nil || s.geminiAPIKey != "",
		Disclaimer:   advisorDisclaimerID,
	}

	cacheKey := familyID + "|" + month + "|" + fingerprint
	s.advisorMu.RLock()
	if ce, ok := s.advisorCache[cacheKey]; ok && time.Now().Before(ce.expiresAt) {
		copied := ce.content
		copied.FromCache = true
		resp.AI = &copied
	}
	s.advisorMu.RUnlock()

	return resp, nil
}

func buildDeterministicInsights(m FinancialAdviceMetrics) []AdvisorInsightItem {
	items := make([]AdvisorInsightItem, 0, 6)

	if m.FreeCash < 0 {
		items = append(items, AdvisorInsightItem{
			Severity:   "danger",
			Title:      "Uang bebas bulan ini minus",
			Detail:     fmt.Sprintf("Uang bebas tercatat %s setelah memperhitungkan tagihan, cicilan, dan sisa alokasi tabungan.", formatAdvisorIDR(m.FreeCash)),
			ActionHint: "Tahan pengeluaran sekunder dulu sampai akhir bulan agar saldo likuid tetap aman.",
		})
	} else if m.Income > 0 && m.SavingsRatePct >= 20 {
		items = append(items, AdvisorInsightItem{
			Severity:   "positive",
			Title:      "Arus kas sangat sehat",
			Detail:     fmt.Sprintf("Keluarga berhasil menyisihkan %.1f%% (%s) dari pemasukan bulan ini.", m.SavingsRatePct, formatAdvisorIDR(m.NetCashflow)),
			ActionHint: "Arahkan sebagian surplus ke Goal prioritas atau dana darurat.",
		})
	} else if m.Income > 0 && m.NetCashflow < 0 {
		items = append(items, AdvisorInsightItem{
			Severity:   "danger",
			Title:      "Pengeluaran melebihi pemasukan",
			Detail:     fmt.Sprintf("Defisit arus kas sebesar %s (%s masuk vs %s keluar).", formatAdvisorIDR(-m.NetCashflow), formatAdvisorIDR(m.Income), formatAdvisorIDR(m.Expense)),
			ActionHint: "Evaluasi kategori pengeluaran terbesar sebelum masuk bulan berikutnya.",
		})
	}

	if len(m.OverBudgetCategories) > 0 {
		items = append(items, AdvisorInsightItem{
			Severity:   "danger",
			Title:      "Anggaran terlampaui",
			Detail:     fmt.Sprintf("Kategori yang melewati batas bulan ini: %s.", strings.Join(m.OverBudgetCategories, ", ")),
			ActionHint: "Sesuaikan realokasi dari pos lain atau kurangi frekuensi belanja kategori tersebut.",
		})
	} else if len(m.NearBudgetCategories) > 0 {
		items = append(items, AdvisorInsightItem{
			Severity:   "warning",
			Title:      "Anggaran hampir penuh",
			Detail:     fmt.Sprintf("Kategori mendekati batas (≥80%%): %s.", strings.Join(m.NearBudgetCategories, ", ")),
			ActionHint: "Pantau ketat sisa hari bulan ini agar tidak jebol.",
		})
	}

	if len(m.TopCategorySpikes) > 0 {
		sp := m.TopCategorySpikes[0]
		items = append(items, AdvisorInsightItem{
			Severity:   "warning",
			Title:      fmt.Sprintf("Pos %s melonjak vs bulan lalu", sp.Category),
			Detail:     fmt.Sprintf("Naik %s (+%d%%) dibanding %s (%s → %s).", formatAdvisorIDR(sp.Delta), sp.DeltaPct, m.PrevMonth, formatAdvisorIDR(sp.Previous), formatAdvisorIDR(sp.Current)),
			ActionHint: "Cek apakah kenaikan bersifat sementara (sekali bayar) atau kebiasaan baru.",
		})
	}

	if m.SmallFrequentSpend != nil {
		items = append(items, AdvisorInsightItem{
			Severity:   "info",
			Title:      "Transaksi kecil sering menumpuk",
			Detail:     fmt.Sprintf("Ada %d transaksi ≤%s dengan total %s (terbanyak di %s).", m.SmallFrequentSpend.Count, formatAdvisorIDR(m.SmallFrequentSpend.Threshold), formatAdvisorIDR(m.SmallFrequentSpend.Total), m.SmallFrequentSpend.TopCategory),
			ActionHint: "Buat batas mingguan untuk jajan/pembelian kecil agar tidak terasa bocor.",
		})
	}

	if m.ProjectedMonthEndExpense > 0 && m.Income > 0 && m.ProjectedMonthEndExpense > m.Income {
		items = append(items, AdvisorInsightItem{
			Severity:   "warning",
			Title:      "Proyeksi akhir bulan melampaui pemasukan",
			Detail:     fmt.Sprintf("Dengan rata-rata %s/hari, total pengeluaran akhir bulan diproyeksikan %s.", formatAdvisorIDR(m.DailyBurnRate), formatAdvisorIDR(m.ProjectedMonthEndExpense)),
			ActionHint: "Turunkan ritme belanja harian agar arus kas tidak minus.",
		})
	}

	if len(m.GoalPaces) > 0 && m.NetCashflow > 0 {
		gp := m.GoalPaces[0]
		items = append(items, AdvisorInsightItem{
			Severity:   "positive",
			Title:      fmt.Sprintf("Progres Goal: %s (%d%%)", gp.Name, gp.ProgressPct),
			Detail:     fmt.Sprintf("Sisa target %s dengan arus kas bersih bulan ini %s.", formatAdvisorIDR(gp.Remaining), formatAdvisorIDR(m.NetCashflow)),
			ActionHint: "Jadwalkan setoran rutin di tanggal gajian agar konsisten.",
		})
	}

	if len(items) == 0 {
		items = append(items, AdvisorInsightItem{
			Severity:   "info",
			Title:      "Data masih sedikit untuk analisis tajam",
			Detail:     "Catat lebih banyak transaksi pemasukan, pengeluaran, dan anggaran kategori agar insight semakin akurat.",
			ActionHint: "Gunakan tombol (+) Catat Cepat atau Tempel Rekap WA untuk melengkapi data bulan ini.",
		})
	}
	return items
}

func buildFallbackAIAdvice(m FinancialAdviceMetrics, rules []AdvisorInsightItem) AIAdvisorContent {
	strengths := make([]string, 0, 2)
	warnings := make([]string, 0, 3)
	plan := make([]string, 0, 3)

	if m.NetCashflow >= 0 && m.Income > 0 {
		strengths = append(strengths, fmt.Sprintf("Arus kas bersih tetap positif (%s).", formatAdvisorIDR(m.NetCashflow)))
	}
	if m.EmergencyMonths >= 3 {
		strengths = append(strengths, fmt.Sprintf("Dana darurat tersedia sekitar %.1f bulan pengeluaran.", m.EmergencyMonths))
	}
	if len(strengths) == 0 {
		strengths = append(strengths, "Catatan keuangan keluarga sudah rapi sehingga pola arus kas mudah dievaluasi bersama.")
	}

	for _, r := range rules {
		if r.Severity == "danger" || r.Severity == "warning" {
			warnings = append(warnings, fmt.Sprintf("%s: %s", r.Title, r.Detail))
		}
		if r.ActionHint != "" && len(plan) < 3 {
			plan = append(plan, r.ActionHint)
		}
	}
	if len(warnings) == 0 {
		warnings = append(warnings, "Tetap pantau pengeluaran harian agar rasio tabungan tidak turun di bawah 20%.")
	}
	if len(plan) < 3 {
		plan = append(plan, "Tinjau ulang anggaran kategori utama bersama pasangan di awal bulan depan.")
	}

	headline := fmt.Sprintf("Skor kesehatan keuangan keluarga %d/100 (%s) pada %s.", m.HealthScore, m.HealthGrade, m.Month)
	return AIAdvisorContent{
		Headline:     headline,
		Strengths:    strengths,
		Warnings:     warnings,
		ActionPlan:   plan,
		CouplePrompt: "Pos pengeluaran mana bulan ini yang paling bisa kita kurangi tanpa mengurangi kenyamanan keluarga?",
		Model:        "rule-engine",
		GeneratedAt:  time.Now().UTC().Format(time.RFC3339),
		FromCache:    false,
		Fallback:     true,
	}
}

func (s *ToolsService) GenerateAIFinancialAdvice(ctx context.Context, familyID, month string, force bool) (*FinancialAdviceResponse, error) {
	resp, err := s.ComputeFinancialAdvice(ctx, familyID, month)
	if err != nil {
		return nil, err
	}
	if !force && resp.AI != nil {
		return resp, nil
	}

	var content *AIAdvisorContent
	if s.advisorLLM != nil {
		c, llmErr := s.advisorLLM(ctx, resp.Metrics, resp.RuleInsights)
		if llmErr == nil && c != nil {
			content = c
		}
	} else if s.geminiAPIKey != "" {
		c, llmErr := s.callGeminiAdvisor(ctx, resp.Metrics, resp.RuleInsights)
		if llmErr == nil && c != nil {
			content = c
		}
	}

	if content == nil {
		fb := buildFallbackAIAdvice(resp.Metrics, resp.RuleInsights)
		resp.AI = &fb
		return resp, nil
	}

	if strings.TrimSpace(content.GeneratedAt) == "" {
		content.GeneratedAt = time.Now().UTC().Format(time.RFC3339)
	}
	content.FromCache = false

	cacheKey := familyID + "|" + resp.Metrics.Month + "|" + resp.Metrics.DataFingerprint
	s.advisorMu.Lock()
	if s.advisorCache == nil {
		s.advisorCache = make(map[string]cachedAIAdvice)
	}
	s.advisorCache[cacheKey] = cachedAIAdvice{content: *content, expiresAt: time.Now().Add(advisorCacheTTL)}
	s.advisorMu.Unlock()

	resp.AI = content
	return resp, nil
}

func (s *ToolsService) callGeminiAdvisor(ctx context.Context, metrics FinancialAdviceMetrics, rules []AdvisorInsightItem) (*AIAdvisorContent, error) {
	payload := map[string]any{
		"metrics":      metrics,
		"ruleInsights": rules,
	}
	rawMetrics, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	prompt := fmt.Sprintf(`Kamu adalah penasihat keuangan keluarga Indonesia yang hangat, objektif, dan praktis untuk pasangan suami-istri di aplikasi AyFa.
Gunakan HANYA angka faktual dari JSON metrik berikut (jangan mengarang angka, jangan memberi saran investasi produk tertentu seperti saham/kripto spesifik).
Balas dalam Bahasa Indonesia yang jelas, suportif, dan langsung bisa dipraktikkan.

Data metrik terhitung:
%s`, string(rawMetrics))

	schema := map[string]any{
		"type": "OBJECT",
		"properties": map[string]any{
			"headline":     map[string]any{"type": "STRING"},
			"strengths":    map[string]any{"type": "ARRAY", "items": map[string]any{"type": "STRING"}},
			"warnings":     map[string]any{"type": "ARRAY", "items": map[string]any{"type": "STRING"}},
			"actionPlan":   map[string]any{"type": "ARRAY", "items": map[string]any{"type": "STRING"}},
			"couplePrompt": map[string]any{"type": "STRING"},
		},
		"required": []string{"headline", "strengths", "warnings", "actionPlan", "couplePrompt"},
	}

	reqBody := map[string]any{
		"contents": []map[string]any{
			{
				"role": "user",
				"parts": []map[string]any{
					{"text": prompt},
				},
			},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"responseSchema":   schema,
			"temperature":      0.2,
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
		return nil, errors.New("gemini advisor tidak mengembalikan respons")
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
		return nil, errors.New("hasil gemini advisor kosong")
	}

	jsonText := strings.TrimSpace(gResp.Candidates[0].Content.Parts[0].Text)
	jsonText = strings.TrimPrefix(jsonText, "```json")
	jsonText = strings.TrimPrefix(jsonText, "```")
	jsonText = strings.TrimSuffix(jsonText, "```")
	jsonText = strings.TrimSpace(jsonText)

	var parsed struct {
		Headline     string   `json:"headline"`
		Strengths    []string `json:"strengths"`
		Warnings     []string `json:"warnings"`
		ActionPlan   []string `json:"actionPlan"`
		CouplePrompt string   `json:"couplePrompt"`
	}
	if err := json.Unmarshal([]byte(jsonText), &parsed); err != nil {
		return nil, err
	}
	return &AIAdvisorContent{
		Headline:     strings.TrimSpace(parsed.Headline),
		Strengths:    parsed.Strengths,
		Warnings:     parsed.Warnings,
		ActionPlan:   parsed.ActionPlan,
		CouplePrompt: strings.TrimSpace(parsed.CouplePrompt),
		Model:        usedModel,
		GeneratedAt:  time.Now().UTC().Format(time.RFC3339),
		FromCache:    false,
		Fallback:     false,
	}, nil
}
