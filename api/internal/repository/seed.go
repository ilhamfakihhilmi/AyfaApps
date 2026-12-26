package repository

import (
	"time"

	"ayfa-api/internal/domain"
)

func (s *MemoryStore) seedDemoData() {
	now := time.Now()
	month := now.Format("2006-01")
	today := now.Format("2006-01-02")
	yesterday := now.AddDate(0, 0, -1).Format("2006-01-02")
	twoDaysAgo := now.AddDate(0, 0, -2).Format("2006-01-02")
	fourDaysAgo := now.AddDate(0, 0, -4).Format("2006-01-02")

	fakih := domain.User{
		UID:         "uid-fakih",
		Email:       "fakih@ayfa.id",
		DisplayName: "Fakih",
		Role:        "Suami",
		FamilyID:    "fam-ayfa-demo",
		Preferences: domain.UserPreferences{Theme: "light", SimpleMode: false},
		CreatedAt:   now.AddDate(0, -6, 0),
	}
	intan := domain.User{
		UID:         "uid-intan",
		Email:       "intan@ayfa.id",
		DisplayName: "Intan",
		Role:        "Istri",
		FamilyID:    "fam-ayfa-demo",
		Preferences: domain.UserPreferences{Theme: "light", SimpleMode: false},
		CreatedAt:   now.AddDate(0, -6, 0),
	}
	outsider := domain.User{
		UID:         "uid-tamu",
		Email:       "tamu@ayfa.id",
		DisplayName: "Raka",
		Role:        "Suami",
		FamilyID:    "fam-lain",
		Preferences: domain.UserPreferences{Theme: "light", SimpleMode: false},
		CreatedAt:   now.AddDate(0, -1, 0),
	}
	s.users[fakih.UID] = fakih
	s.users[intan.UID] = intan
	s.users[outsider.UID] = outsider

	fam := domain.Family{
		ID:                   "fam-ayfa-demo",
		Name:                 "Keluarga Fakih & Intan",
		Timezone:             "Asia/Jakarta",
		Currency:             "IDR",
		AllocationNeedsPct:   50,
		AllocationWantsPct:   30,
		AllocationSavingsPct: 20,
		CreatedBy:            fakih.UID,
		CreatedAt:            now.AddDate(0, -6, 0),
	}
	fd := newFamilyData(fam)
	fd.Members[fakih.UID] = domain.Member{UID: fakih.UID, DisplayName: fakih.DisplayName, Email: fakih.Email, Role: fakih.Role, JoinedAt: fam.CreatedAt}
	fd.Members[intan.UID] = domain.Member{UID: intan.UID, DisplayName: intan.DisplayName, Email: intan.Email, Role: intan.Role, JoinedAt: fam.CreatedAt.Add(time.Hour)}

	// Wallets (integer Rupiah / USD cents)
	wallets := []domain.Wallet{
		{ID: "wal-bca", Name: "BCA Keluarga", Type: "bank", Currency: "IDR", Balance: 24500000, RateToIDR: 1, BalanceIDR: 24500000, IsLiquid: true, Book: "keluarga", CreatedAt: fam.CreatedAt, UpdatedAt: now},
		{ID: "wal-gopay", Name: "GoPay Harian", Type: "ewallet", Currency: "IDR", Balance: 1850000, RateToIDR: 1, BalanceIDR: 1850000, IsLiquid: true, Book: "keluarga", CreatedAt: fam.CreatedAt, UpdatedAt: now},
		{ID: "wal-tabungan", Name: "Tabungan Bersama", Type: "bank", Currency: "IDR", Balance: 42000000, RateToIDR: 1, BalanceIDR: 42000000, IsLiquid: true, Book: "keluarga", CreatedAt: fam.CreatedAt, UpdatedAt: now},
		{ID: "wal-usaha", Name: "Kas Usaha Kue Intan", Type: "cash", Currency: "IDR", Balance: 6750000, RateToIDR: 1, BalanceIDR: 6750000, IsLiquid: true, Book: "usaha", OwnerUID: intan.UID, CreatedAt: fam.CreatedAt, UpdatedAt: now},
		{ID: "wal-usd", Name: "Tabungan USD", Type: "investment", Currency: "USD", Balance: 50000, RateToIDR: 16000, BalanceIDR: 8000000, IsLiquid: false, Book: "keluarga", CreatedAt: fam.CreatedAt, UpdatedAt: now},
	}
	for _, w := range wallets {
		fd.Wallets[w.ID] = w
	}

	// Transactions
	txs := []domain.Transaction{
		{ID: "tx-1", Type: "income", Book: "keluarga", WalletID: "wal-bca", WalletName: "BCA Keluarga", Category: "Gaji", AllocationGroup: "needs", Amount: 14500000, Currency: "IDR", AmountIDR: 14500000, Note: "Gaji bulanan Fakih", Date: month + "-01", CreatedBy: fakih.UID, CreatedByName: fakih.DisplayName, CreatedAt: now.AddDate(0, 0, -15)},
		{ID: "tx-2", Type: "income", Book: "usaha", WalletID: "wal-usaha", WalletName: "Kas Usaha Kue Intan", Category: "Penjualan", AllocationGroup: "needs", Amount: 4200000, Currency: "IDR", AmountIDR: 4200000, Note: "Pesanan kue hampers minggu ini", Date: fourDaysAgo, CreatedBy: intan.UID, CreatedByName: intan.DisplayName, CreatedAt: now.AddDate(0, 0, -4)},
		{ID: "tx-3", Type: "expense", Book: "keluarga", WalletID: "wal-bca", WalletName: "BCA Keluarga", Category: "Belanja Bulanan", AllocationGroup: "needs", Amount: 1850000, Currency: "IDR", AmountIDR: 1850000, Note: "Groceries & kebutuhan dapur", Date: twoDaysAgo, CreatedBy: intan.UID, CreatedByName: intan.DisplayName, CreatedAt: now.AddDate(0, 0, -2)},
		{ID: "tx-4", Type: "expense", Book: "keluarga", WalletID: "wal-gopay", WalletName: "GoPay Harian", Category: "Makan & Kopi", AllocationGroup: "wants", Amount: 165000, Currency: "IDR", AmountIDR: 165000, Note: "Makan malam santai berdua", Date: yesterday, CreatedBy: fakih.UID, CreatedByName: fakih.DisplayName, CreatedAt: now.AddDate(0, 0, -1)},
		{ID: "tx-5", Type: "expense", Book: "keluarga", WalletID: "wal-bca", WalletName: "BCA Keluarga", Category: "Transportasi", AllocationGroup: "needs", Amount: 350000, Currency: "IDR", AmountIDR: 350000, Note: "Isi bensin Pertamax & tol", Date: yesterday, CreatedBy: fakih.UID, CreatedByName: fakih.DisplayName, CreatedAt: now.AddDate(0, 0, -1).Add(2 * time.Hour)},
		{ID: "tx-6", Type: "transfer", Book: "keluarga", WalletID: "wal-bca", WalletName: "BCA Keluarga", ToWalletID: "wal-tabungan", ToWalletName: "Tabungan Bersama", Category: "Transfer", AllocationGroup: "savings", Amount: 2000000, Currency: "IDR", AmountIDR: 2000000, Note: "Sisih rutin tabungan bulan ini", Date: today, CreatedBy: fakih.UID, CreatedByName: fakih.DisplayName, CreatedAt: now.Add(-3 * time.Hour)},
		{ID: "tx-7", Type: "expense", Book: "usaha", WalletID: "wal-usaha", WalletName: "Kas Usaha Kue Intan", Category: "Bahan Baku", AllocationGroup: "needs", Amount: 950000, Currency: "IDR", AmountIDR: 950000, Note: "Mentega, tepung, dan kemasan box", Date: today, CreatedBy: intan.UID, CreatedByName: intan.DisplayName, CreatedAt: now.Add(-90 * time.Minute)},
	}
	for _, tx := range txs {
		fd.Transactions[tx.ID] = tx
	}

	// Budgets
	budgets := []domain.Budget{
		{ID: "bgt-1", Month: month, Category: "Belanja Bulanan", AllocationGroup: "needs", LimitAmount: 3500000, CreatedAt: fam.CreatedAt},
		{ID: "bgt-2", Month: month, Category: "Makan & Kopi", AllocationGroup: "wants", LimitAmount: 1500000, CreatedAt: fam.CreatedAt},
		{ID: "bgt-3", Month: month, Category: "Transportasi", AllocationGroup: "needs", LimitAmount: 1200000, CreatedAt: fam.CreatedAt},
		{ID: "bgt-4", Month: month, Category: "Hiburan Keluarga", AllocationGroup: "wants", LimitAmount: 1000000, CreatedAt: fam.CreatedAt},
	}
	for _, b := range budgets {
		fd.Budgets[b.ID] = b
	}

	// Bills
	bills := []domain.Bill{
		{ID: "bill-1", Name: "Listrik PLN", Category: "Utilitas", Amount: 650000, DueDay: 20, DueDate: month + "-20", Recurrence: "monthly", IsPaid: false, WalletID: "wal-bca", CreatedAt: fam.CreatedAt},
		{ID: "bill-2", Name: "Internet IndiHome", Category: "Utilitas", Amount: 385000, DueDay: 25, DueDate: month + "-25", Recurrence: "monthly", IsPaid: false, WalletID: "wal-bca", CreatedAt: fam.CreatedAt},
		{ID: "bill-3", Name: "BPJS Kesehatan", Category: "Kesehatan", Amount: 300000, DueDay: 10, DueDate: month + "-10", Recurrence: "monthly", IsPaid: true, PaidMonth: month, WalletID: "wal-bca", CreatedAt: fam.CreatedAt},
	}
	for _, b := range bills {
		fd.Bills[b.ID] = b
	}

	// Debts
	debts := []domain.Debt{
		{ID: "debt-1", Name: "KPR Rumah Cluster", Kind: "kpr", Direction: "owe", Counterparty: "Bank Mandiri", TotalAmount: 650000000, RemainingAmount: 482000000, MonthlyInstallment: 4800000, DueDay: 28, InterestBps: 725, CreatedAt: fam.CreatedAt},
		{ID: "debt-2", Name: "PayLater Mesin Oven", Kind: "paylater", Direction: "owe", Counterparty: "SPayLater", TotalAmount: 3600000, RemainingAmount: 1200000, MonthlyInstallment: 600000, DueDay: 15, InterestBps: 0, CreatedAt: fam.CreatedAt},
		{ID: "debt-3", Name: "Piutang Pesanan Kantor", Kind: "piutang", Direction: "owed", Counterparty: "PT Sinar Jaya", TotalAmount: 1500000, RemainingAmount: 1500000, MonthlyInstallment: 0, DueDay: 30, InterestBps: 0, CreatedAt: fam.CreatedAt},
	}
	for _, d := range debts {
		fd.Debts[d.ID] = d
	}

	// Goals
	goals := []domain.Goal{
		{ID: "goal-1", Name: "Dana Pendidikan Anak", Kind: "pendidikan", TargetAmount: 100000000, CurrentAmount: 28000000, MonthlyTarget: 2000000, TargetDate: now.AddDate(3, 0, 0).Format("2006-01-02"), CreatedAt: fam.CreatedAt},
		{ID: "goal-2", Name: "Dana Darurat 12 Bulan", Kind: "darurat", TargetAmount: 60000000, CurrentAmount: 42000000, MonthlyTarget: 1500000, TargetDate: now.AddDate(1, 0, 0).Format("2006-01-02"), CreatedAt: fam.CreatedAt},
		{ID: "goal-3", Name: "Liburan Keluarga Bali", Kind: "liburan", TargetAmount: 15000000, CurrentAmount: 9500000, MonthlyTarget: 1000000, TargetDate: now.AddDate(0, 6, 0).Format("2006-01-02"), CreatedAt: fam.CreatedAt},
	}
	for _, g := range goals {
		fd.Goals[g.ID] = g
	}

	// Assets
	assets := []domain.Asset{
		{ID: "ast-1", Name: "Emas Antam 25 Gram", Kind: "emas", ValueAmount: 38750000, CostBasis: 29500000, IsLiquid: true, Note: "Disimpan di safe deposit box", UpdatedAt: now},
		{ID: "ast-2", Name: "Reksadana Pasar Uang", Kind: "reksadana", ValueAmount: 22400000, CostBasis: 20000000, IsLiquid: true, Note: "Bibit bersama", UpdatedAt: now},
		{ID: "ast-3", Name: "Rumah Tinggal", Kind: "properti", ValueAmount: 920000000, CostBasis: 780000000, IsLiquid: false, Note: "Estimasi nilai pasar", UpdatedAt: now},
	}
	for _, a := range assets {
		fd.Assets[a.ID] = a
	}

	// Calendar
	events := []domain.Event{
		{ID: "evt-1", Title: "Kumpul Keluarga Besar", Description: "Makan siang bersama orang tua dan adik", StartAt: now.AddDate(0, 0, 3).Format("2006-01-02") + "T11:30", EndAt: now.AddDate(0, 0, 3).Format("2006-01-02") + "T14:30", Location: "Rumah Ibu, Bandung", BudgetAmount: 1200000, SpentAmount: 300000, CreatedBy: fakih.UID, CreatedAt: now},
		{ID: "evt-2", Title: "Date Night Bulanan", Description: "Evaluasi ringan keuangan + makan malam tenang", StartAt: now.AddDate(0, 0, 7).Format("2006-01-02") + "T19:00", EndAt: now.AddDate(0, 0, 7).Format("2006-01-02") + "T21:30", Location: "Kopi & Resto Selatan", BudgetAmount: 500000, SpentAmount: 0, CreatedBy: intan.UID, CreatedAt: now},
	}
	for _, e := range events {
		fd.Events[e.ID] = e
	}
	tasks := []domain.Task{
		{ID: "tsk-1", Title: "Cek stok susu & buah mingguan", DueDate: now.AddDate(0, 0, 1).Format("2006-01-02"), AssigneeUID: intan.UID, AssigneeName: intan.DisplayName, Completed: false, Priority: "sedang", CreatedAt: now},
		{ID: "tsk-2", Title: "Jadwalkan servis rutin HR-V", DueDate: now.AddDate(0, 0, 5).Format("2006-01-02"), AssigneeUID: fakih.UID, AssigneeName: fakih.DisplayName, Completed: false, Priority: "tinggi", CreatedAt: now},
		{ID: "tsk-3", Title: "Arsipkan nota belanja usaha bulan lalu", DueDate: today, AssigneeUID: intan.UID, AssigneeName: intan.DisplayName, Completed: true, Priority: "rendah", CreatedAt: now},
	}
	for _, t := range tasks {
		fd.Tasks[t.ID] = t
	}
	shopping := []domain.ShoppingItem{
		{ID: "shp-1", Name: "Beras Pandan Wangi", Quantity: "5 kg", EstimatedPrice: 85000, Category: "Dapur", Checked: false, CreatedAt: now},
		{ID: "shp-2", Name: "Minyak Goreng", Quantity: "2 liter", EstimatedPrice: 38000, Category: "Dapur", Checked: false, CreatedAt: now},
		{ID: "shp-3", Name: "Sabun Cuci Piring", Quantity: "1 pouch", EstimatedPrice: 22000, Category: "Rumah", Checked: true, CreatedAt: now},
	}
	for _, it := range shopping {
		fd.ShoppingItems[it.ID] = it
	}
	links := []domain.LinkItem{
		{ID: "lnk-1", Title: "Portal BPJS Kesehatan", URL: "https://bpjs-kesehatan.go.id", Category: "Kesehatan", Note: "Cek status kepesertaan keluarga", CreatedAt: now},
		{ID: "lnk-2", Title: "Folder Dokumen Keluarga (Drive)", URL: "https://drive.google.com", Category: "Dokumen", Note: "Scan KK, Akta, Polis asuransi", CreatedAt: now},
	}
	for _, l := range links {
		fd.Links[l.ID] = l
	}

	// Maintenance
	vehicles := []domain.Vehicle{
		{ID: "veh-1", Name: "Honda HR-V SE", PlateNumber: "B 1842 AYF", Kind: "mobil", OdometerKm: 28450, NextServiceKm: 30000, NextServiceDate: now.AddDate(0, 1, 10).Format("2006-01-02"), TaxDueDate: now.AddDate(0, 2, 14).Format("2006-01-02"), STNKDueDate: now.AddDate(2, 2, 14).Format("2006-01-02"), CreatedAt: fam.CreatedAt},
		{ID: "veh-2", Name: "Vespa Sprint S", PlateNumber: "B 4421 KLM", Kind: "motor", OdometerKm: 11200, NextServiceKm: 12000, NextServiceDate: now.AddDate(0, 0, 18).Format("2006-01-02"), TaxDueDate: now.AddDate(0, 0, 24).Format("2006-01-02"), STNKDueDate: now.AddDate(1, 0, 24).Format("2006-01-02"), CreatedAt: fam.CreatedAt},
	}
	for _, v := range vehicles {
		fd.Vehicles[v.ID] = v
	}
	serviceLogs := []domain.ServiceLog{
		{ID: "srv-1", VehicleID: "veh-1", VehicleName: "Honda HR-V SE", ServiceDate: now.AddDate(0, -4, 0).Format("2006-01-02"), OdometerKm: 20100, Description: "Ganti oli mesin, filter oli, balancing ban", CostAmount: 1350000, Workshop: "Bengkel Resmi Pondok Indah", CreatedAt: fam.CreatedAt},
		{ID: "srv-2", VehicleID: "veh-2", VehicleName: "Vespa Sprint S", ServiceDate: now.AddDate(0, -3, 0).Format("2006-01-02"), OdometerKm: 9000, Description: "Servis CVT, ganti oli gardan & kampas rem", CostAmount: 420000, Workshop: "Bengkel Scooter Kemang", CreatedAt: fam.CreatedAt},
	}
	for _, sl := range serviceLogs {
		fd.ServiceLogs[sl.ID] = sl
	}
	homeAssets := []domain.HomeAsset{
		{ID: "hme-1", Name: "AC Inverter Kamar Utama", Category: "elektronik", PurchaseDate: "2023-05-12", WarrantyUntil: "2028-05-12", LastMaintenanceDate: now.AddDate(0, -2, 0).Format("2006-01-02"), NextMaintenanceDate: now.AddDate(0, 1, 0).Format("2006-01-02"), EstimatedCost: 150000, Note: "Cuci AC rutin setiap 3 bulan", CreatedAt: fam.CreatedAt},
		{ID: "hme-2", Name: "Filter Air Minum RO", Category: "rumah", PurchaseDate: "2024-02-01", WarrantyUntil: "2026-02-01", LastMaintenanceDate: now.AddDate(0, -5, 0).Format("2006-01-02"), NextMaintenanceDate: now.AddDate(0, 0, 20).Format("2006-01-02"), EstimatedCost: 350000, Note: "Ganti cartridge sedimen & karbon", CreatedAt: fam.CreatedAt},
	}
	for _, h := range homeAssets {
		fd.HomeAssets[h.ID] = h
	}

	// Berdua
	journals := []domain.Journal{
		{ID: "jrn-1", Title: "Syukur akhir pekan yang tenang", Content: "Senang banget minggu ini sempat sarapan berdua tanpa buru-buru dan obrolan keuangan kita terasa makin kompak.", Mood: "hangat", ReflectionPrompt: "Hal kecil apa dari pasangan yang paling kamu syukuri minggu ini?", Date: yesterday, AuthorUID: intan.UID, AuthorName: intan.DisplayName, CreatedAt: now.AddDate(0, 0, -1)},
	}
	for _, j := range journals {
		fd.Journals[j.ID] = j
	}
	timeline := []domain.TimelineItem{
		{ID: "tml-1", Title: "Serah terima kunci rumah pertama", Date: "2023-03-18", Story: "Hari pertama masuk rumah kosong dengan dua cangkir kopi di lantai ruang tamu.", MilestoneType: "rumah", CreatedBy: fakih.UID, CreatedAt: fam.CreatedAt},
		{ID: "tml-2", Title: "Pesanan ke-100 Usaha Kue Intan", Date: "2025-08-09", Story: "Merayakan pencapaian usaha sampingan pertama sambil mulai rutin memisahkan buku usaha dan keluarga.", MilestoneType: "pencapaian", CreatedBy: intan.UID, CreatedAt: fam.CreatedAt},
	}
	for _, t := range timeline {
		fd.Timeline[t.ID] = t
	}
	approvals := []domain.Approval{
		{ID: "apr-1", Title: "Beli Vacuum Cleaner Cordless", Description: "Untuk mempercepat bersih-bersih ruang keluarga & sofa", Amount: 2400000, Category: "Rumah Tangga", RequestedBy: intan.UID, RequestedByName: intan.DisplayName, Status: "pending", CreatedAt: now.Add(-6 * time.Hour)},
	}
	for _, a := range approvals {
		fd.Approvals[a.ID] = a
	}
	splits := []domain.SplitExpense{
		{ID: "spl-1", Title: "Kado ulang tahun orang tua", TotalAmount: 1000000, PaidByUID: fakih.UID, PaidByName: fakih.DisplayName, HusbandShare: 500000, WifeShare: 500000, Settled: false, Date: twoDaysAgo, CreatedAt: now.AddDate(0, 0, -2)},
	}
	for _, sp := range splits {
		fd.Splits[sp.ID] = sp
	}

	s.families[fam.ID] = fd

	// Create empty separate family for outsider user so isolation tests work smoothly
	outsiderFam := domain.Family{
		ID:                   "fam-lain",
		Name:                 "Keluarga Raka",
		Timezone:             "Asia/Jakarta",
		Currency:             "IDR",
		AllocationNeedsPct:   50,
		AllocationWantsPct:   30,
		AllocationSavingsPct: 20,
		CreatedBy:            outsider.UID,
		CreatedAt:            outsider.CreatedAt,
	}
	ofd := newFamilyData(outsiderFam)
	ofd.Members[outsider.UID] = domain.Member{UID: outsider.UID, DisplayName: outsider.DisplayName, Email: outsider.Email, Role: outsider.Role, JoinedAt: outsider.CreatedAt}
	s.families[outsiderFam.ID] = ofd
}
