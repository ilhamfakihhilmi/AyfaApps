package handler

import (
	"firebase.google.com/go/v4/auth"
	"github.com/gin-gonic/gin"

	"ayfa-api/internal/config"
	"ayfa-api/internal/middleware"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/service"
	"ayfa-api/internal/version"
)

func BuildRouter(cfg *config.Config, store repository.Store, fbAuth *auth.Client) *gin.Engine {
	return BuildRouterWithMessaging(cfg, store, fbAuth, nil)
}

func BuildRouterWithMessaging(cfg *config.Config, store repository.Store, fbAuth *auth.Client, pusher service.FCMPusher) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.CORS(cfg.CORSOrigin))

	fin := service.NewFinanceService(store)
	fam := service.NewFamilyService(store)
	prv := service.NewPrivateService(store, cfg.EncryptionKey, cfg.PrivateSessionSecret)
	tools := service.NewToolsService(store, fin, cfg.GeminiAPIKey)
	tools.SetGeminiModel(cfg.GeminiModel)
	notif := service.NewNotificationService(store, pusher)
	notif.SetWebPushConfig(service.WebPushConfig{
		PublicKey:  cfg.VAPIDPublicKey,
		PrivateKey: cfg.VAPIDPrivateKey,
		Subject:    cfg.VAPIDSubject,
	})
	if qSched := service.NewHTTPQueueScheduler(cfg.SchedulerEnqueueURL, cfg.CloudTasksSecret); qSched != nil {
		notif.SetScheduler(qSched)
	}
	child := service.NewChildService(store, fin)
	child.SetNotificationService(notif)
	ibadah := service.NewIbadahService(store, notif)
	notif.SetPrayerSweeper(ibadah.SweepAllPrayerNotifications)
	backupSvc := service.NewBackupService(store, cfg.EncryptionKey, cfg.PrivateSessionSecret, service.BackupConfig{
		FrontendURL:   cfg.FrontendURL,
		ClientID:      cfg.GDriveClientID,
		ClientSecret:  cfg.GDriveClientSecret,
		RedirectURI:   cfg.GDriveRedirectURI,
		RefreshToken:  cfg.GDriveRefreshToken,
		FolderID:      cfg.GDriveFolderID,
		FolderName:    cfg.GDriveFolderName,
		RetentionDays: cfg.GDriveRetentionDays,
	})
	h := NewAPIHandler(cfg.AppMode, store, fin, fam, prv, tools, child)
	h.notif = notif
	h.ibadah = ibadah
	h.backup = backupSvc
	h.cloudTasksSecret = cfg.CloudTasksSecret

	v1 := r.Group("/api/v1")
	v1.Use(func(c *gin.Context) {
		c.Header("X-Ayfa-App-Version", version.Version)
		c.Header("X-Ayfa-API-Version", version.APIVersion)
		c.Next()
	})
	v1.GET("/health", h.Health)
	v1.GET("/reference/si-kecil", h.GetSiKecilReference)
	v1.GET("/ibadah/cities", h.ListIbadahCities)
	v1.GET("/ibadah/schedule", h.GetIbadahSchedule)
	v1.GET("/ibadah/quran/surahs", h.ListQuranSurahs)
	v1.GET("/ibadah/quran/surahs/:number", h.GetQuranSurah)
	v1.GET("/ibadah/doa", h.ListDailyDoas)
	v1.GET("/invites/preview", h.PreviewInvite)
	v1.GET("/auth/dev-accounts", h.DevAccounts)
	v1.POST("/auth/dev-register", h.DevRegister)
	v1.POST("/auth/dev-login", h.DevLogin)
	v1.POST("/internal/notifications/dispatch", h.InternalDispatchNotification)
	v1.POST("/internal/notifications/sweep-due", h.InternalSweepDueNotifications)
	v1.GET("/internal/notifications/sweep-due", h.InternalSweepDueNotifications)
	v1.POST("/internal/backup/run", h.InternalRunScheduledBackup)
	v1.GET("/backup/gdrive/callback", h.GDriveOAuthCallback)
	v1.POST("/ingest/transaction", h.IngestCapturedTransaction)
	v1.GET("/ingest/sweep", h.IngestSweepFamilyReminders)
	v1.POST("/ingest/sweep", h.IngestSweepFamilyReminders)

	authed := v1.Group("")
	authed.Use(middleware.Auth(cfg.AppMode, fbAuth, store))
	authed.GET("/me", h.Me)
	authed.PUT("/me/profile", h.UpdateProfile)
	authed.PUT("/me/preferences", h.UpdatePreferences)
	authed.POST("/me/password", h.UpdatePassword)
	authed.GET("/notifications", h.ListNotifications)
	authed.POST("/notifications/read-all", h.MarkAllNotificationsRead)
	authed.POST("/notifications/:notifId/action", h.ActOnNotification)
	authed.POST("/notifications/:notifId/confirm-tx", h.ConfirmCapturedTx)
	authed.GET("/me/capture-token", h.GetCaptureToken)
	authed.POST("/me/capture-token/rotate", h.RotateCaptureToken)
	authed.GET("/me/notification-prefs", h.GetNotificationPrefs)
	authed.PUT("/me/notification-prefs", h.UpdateNotificationPrefs)
	authed.GET("/me/devices", h.ListMyDevices)
	authed.POST("/me/devices", h.RegisterMyDevice)
	authed.POST("/me/devices/test-push", h.TestMyDevicePush)
	authed.DELETE("/me/devices/:deviceId", h.DeleteMyDevice)
	authed.GET("/me/ibadah/prefs", h.GetMyIbadahPrefs)
	authed.PUT("/me/ibadah/prefs", h.UpdateMyIbadahPrefs)
	authed.POST("/me/ibadah/evaluate", h.EvaluateMyIbadahAlerts)
	authed.GET("/me/ibadah/quran", h.GetMyQuranState)
	authed.PUT("/me/ibadah/quran", h.UpdateMyQuranState)
	authed.GET("/me/ibadah/tracker", h.GetMyIbadahTracker)
	authed.PUT("/me/ibadah/tracker", h.UpdateMyIbadahTracker)
	authed.PUT("/me/ibadah/checklist/:date", h.UpsertMyIbadahChecklist)
	authed.POST("/families", h.CreateFamily)
	authed.POST("/invites/accept", h.AcceptInvite)

	// Private space strictly scoped to caller uid
	prvGrp := authed.Group("/private")
	prvGrp.GET("/status", h.PrivateStatus)
	prvGrp.POST("/pin/setup", h.PrivateSetupPIN)
	prvGrp.POST("/pin/verify", h.PrivateVerifyPIN)
	prvGrp.POST("/pin/change", h.PrivateChangePIN)
	prvGrp.GET("/items", h.ListPrivateItems)
	prvGrp.POST("/items", h.CreatePrivateItem)
	prvGrp.PUT("/items/:id", h.UpdatePrivateItem)
	prvGrp.DELETE("/items/:id", h.DeletePrivateItem)

	// Family-scoped routes (verified membership)
	famGrp := authed.Group("/families/:familyId")
	famGrp.Use(middleware.FamilyMember(store))
	famGrp.GET("", h.GetFamily)
	famGrp.PUT("/settings", h.UpdateFamilySettings)
	famGrp.GET("/members", h.ListMembers)
	famGrp.GET("/invites", h.ListInvites)
	famGrp.POST("/invites", h.CreateInvite)
	famGrp.GET("/stream", h.Stream)

	famGrp.GET("/dashboard", h.Dashboard)
	famGrp.GET("/reports", h.Reports)
	famGrp.GET("/reports/advice", h.GetFinancialAdvice)
	famGrp.GET("/reports/export.pdf", h.ExportMonthlyReportPDF)
	famGrp.POST("/ai/financial-advice", h.GenerateFinancialAdvice)

	famGrp.GET("/wallets", h.ListWallets)
	famGrp.POST("/wallets", h.CreateWallet)
	famGrp.PUT("/wallets/:id", h.UpdateWallet)
	famGrp.DELETE("/wallets/:id", h.DeleteWallet)

	famGrp.GET("/transactions", h.ListTransactions)
	famGrp.POST("/transactions", h.CreateTransaction)
	famGrp.PUT("/transactions/:id", h.UpdateTransaction)
	famGrp.PATCH("/transactions/:id/reimburse", h.UpdateTransactionReimburse)
	famGrp.POST("/transactions/sync", h.SyncTransactions)
	famGrp.POST("/transactions/bulk-delete", h.BulkDeleteTransactions)
	famGrp.DELETE("/transactions/:id", h.DeleteTransaction)

	famGrp.GET("/budgets", h.ListBudgets)
	famGrp.POST("/budgets", h.CreateBudget)
	famGrp.DELETE("/budgets/:id", h.DeleteBudget)

	famGrp.GET("/bills", h.ListBills)
	famGrp.POST("/bills", h.CreateBill)
	famGrp.POST("/bills/:id/pay", h.PayBill)
	famGrp.DELETE("/bills/:id", h.DeleteBill)

	famGrp.GET("/debts", h.ListDebts)
	famGrp.POST("/debts", h.CreateDebt)
	famGrp.POST("/debts/:id/pay", h.PayDebt)
	famGrp.DELETE("/debts/:id", h.DeleteDebt)

	famGrp.GET("/goals", h.ListGoals)
	famGrp.POST("/goals", h.CreateGoal)
	famGrp.POST("/goals/:id/contribute", h.ContributeGoal)
	famGrp.DELETE("/goals/:id", h.DeleteGoal)

	famGrp.GET("/assets", h.ListAssets)
	famGrp.POST("/assets", h.CreateAsset)
	famGrp.DELETE("/assets/:id", h.DeleteAsset)

	famGrp.GET("/events", h.ListEvents)
	famGrp.POST("/events", h.CreateEvent)
	famGrp.PUT("/events/:id", h.UpdateEvent)
	famGrp.DELETE("/events/:id", h.DeleteEvent)
	famGrp.GET("/events.ics", h.ExportICS)

	famGrp.GET("/tasks", h.ListTasks)
	famGrp.POST("/tasks", h.CreateTask)
	famGrp.PUT("/tasks/:id", h.UpdateTask)
	famGrp.DELETE("/tasks/:id", h.DeleteTask)

	famGrp.GET("/shopping", h.ListShopping)
	famGrp.POST("/shopping", h.CreateShopping)
	famGrp.PUT("/shopping/:id", h.UpdateShopping)
	famGrp.DELETE("/shopping/:id", h.DeleteShopping)

	famGrp.GET("/links", h.ListLinks)
	famGrp.POST("/links", h.CreateLink)
	famGrp.DELETE("/links/:id", h.DeleteLink)

	famGrp.GET("/vehicles", h.ListVehicles)
	famGrp.POST("/vehicles", h.CreateVehicle)
	famGrp.PUT("/vehicles/:id", h.UpdateVehicle)
	famGrp.DELETE("/vehicles/:id", h.DeleteVehicle)

	famGrp.GET("/service-logs", h.ListServiceLogs)
	famGrp.POST("/service-logs", h.CreateServiceLog)
	famGrp.DELETE("/service-logs/:id", h.DeleteServiceLog)

	famGrp.GET("/home-assets", h.ListHomeAssets)
	famGrp.POST("/home-assets", h.CreateHomeAsset)
	famGrp.DELETE("/home-assets/:id", h.DeleteHomeAsset)

	famGrp.GET("/conversation-cards", h.ConversationCards)
	famGrp.GET("/journals", h.ListJournals)
	famGrp.POST("/journals", h.CreateJournal)
	famGrp.PUT("/journals/:id", h.UpdateJournal)
	famGrp.DELETE("/journals/:id", h.DeleteJournal)

	famGrp.GET("/timeline", h.ListTimeline)
	famGrp.POST("/timeline", h.CreateTimeline)
	famGrp.PUT("/timeline/:id", h.UpdateTimeline)
	famGrp.DELETE("/timeline/:id", h.DeleteTimeline)

	famGrp.GET("/approvals", h.ListApprovals)
	famGrp.POST("/approvals", h.CreateApproval)
	famGrp.POST("/approvals/:id/decide", h.DecideApproval)
	famGrp.DELETE("/approvals/:id", h.DeleteApproval)

	famGrp.GET("/splits", h.ListSplits)
	famGrp.POST("/splits", h.CreateSplit)
	famGrp.POST("/splits/:id/settle", h.SettleSplit)
	famGrp.DELETE("/splits/:id", h.DeleteSplit)

	famGrp.POST("/ai/chat", h.AIChat)
	famGrp.POST("/ai/voice-parse", h.ParseVoice)
	famGrp.POST("/ai/voice-transcribe", h.TranscribeVoiceAudio)
	famGrp.POST("/ai/wa-recap/parse", h.ParseWARecap)
	famGrp.POST("/ai/wa-recap/confirm", h.ConfirmWARecap)
	famGrp.POST("/ai/tx-capture/test", h.SimulateTxCapture)
	famGrp.GET("/ai/category-rules", h.ListCategoryRules)
	famGrp.POST("/ai/category-rules", h.UpsertCategoryRule)
	famGrp.DELETE("/ai/category-rules/:keyword", h.DeleteCategoryRule)
	famGrp.POST("/tools/scan-receipt", h.ScanReceipt)
	famGrp.POST("/tools/import", h.ImportTransactions)
	famGrp.GET("/tools/export.xlsx", h.ExportExcel)
	famGrp.GET("/tools/export.csv", h.ExportCSV)
	famGrp.GET("/tools/google-sheets", h.GoogleSheets)
	famGrp.GET("/search", h.Search)
	famGrp.GET("/trash", h.Trash)
	famGrp.POST("/trash/restore", h.Restore)

	// Si Kecil (Tahap 1: Profil Anak & Mode Kehamilan)
	famGrp.GET("/children", h.ListChildren)
	famGrp.POST("/children", h.CreateChild)
	famGrp.PUT("/children/:childId", h.UpdateChild)
	famGrp.DELETE("/children/:childId", h.DeleteChild)
	famGrp.POST("/children/:childId/born", h.MarkChildBorn)
	famGrp.POST("/children/:childId/delivery-goal", h.LinkDeliveryGoal)
	famGrp.POST("/children/:childId/checklist", h.AddChecklistItem)
	famGrp.PUT("/children/:childId/checklist/:itemId", h.UpdateChecklistItem)
	famGrp.DELETE("/children/:childId/checklist/:itemId", h.DeleteChecklistItem)
	famGrp.POST("/children/:childId/name-ideas", h.AddNameIdea)
	famGrp.POST("/children/:childId/name-ideas/:ideaId/rate", h.RateNameIdea)
	famGrp.POST("/children/:childId/name-ideas/:ideaId/choose", h.ChooseNameIdea)
	famGrp.DELETE("/children/:childId/name-ideas/:ideaId", h.DeleteNameIdea)
	famGrp.GET("/children/:childId/pregnancy-visits", h.ListPregnancyVisits)
	famGrp.POST("/children/:childId/pregnancy-visits", h.CreatePregnancyVisit)
	famGrp.DELETE("/children/:childId/pregnancy-visits/:visitId", h.DeletePregnancyVisit)

	// Si Kecil (Tahap 2: Catat Harian, Offline Sync & Stok ASIP FIFO)
	famGrp.GET("/children/:childId/activities", h.ListChildActivities)
	famGrp.GET("/children/:childId/daily-summary", h.ChildDailySummary)
	famGrp.POST("/children/:childId/activities", h.CreateChildActivity)
	famGrp.POST("/children/:childId/activities/sync", h.SyncChildActivities)
	famGrp.DELETE("/children/:childId/activities/:activityId", h.DeleteChildActivity)
	famGrp.GET("/children/:childId/milk-stock", h.ListMilkStock)
	famGrp.POST("/children/:childId/milk-stock", h.AddMilkStock)
	famGrp.POST("/children/:childId/milk-stock/consume", h.ConsumeMilkStock)
	famGrp.DELETE("/children/:childId/milk-stock/:batchId", h.DeleteMilkStock)

	// Si Kecil (Tahap 3: Tumbuh Kembang WHO & Imunisasi IDAI/Kemenkes)
	famGrp.GET("/children/:childId/growth", h.ListGrowthRecords)
	famGrp.POST("/children/:childId/growth", h.CreateGrowthRecord)
	famGrp.DELETE("/children/:childId/growth/:recordId", h.DeleteGrowthRecord)
	famGrp.GET("/children/:childId/immunizations", h.ListImmunizations)
	famGrp.POST("/children/:childId/immunizations/init", h.InitImmunizations)
	famGrp.POST("/children/:childId/immunizations", h.CreateImmunization)
	famGrp.PUT("/children/:childId/immunizations/:immId", h.UpdateImmunization)
	famGrp.DELETE("/children/:childId/immunizations/:immId", h.DeleteImmunization)

	// Si Kecil (Tahap 4: MPASI, Milestone, Kesehatan, Dokumen, Stok & Pengeluaran Anak, Ekspor PDF)
	famGrp.GET("/children/:childId/meals", h.ListChildMeals)
	famGrp.POST("/children/:childId/meals", h.CreateChildMeal)
	famGrp.DELETE("/children/:childId/meals/:mealId", h.DeleteChildMeal)
	famGrp.GET("/children/:childId/milestones", h.ListChildMilestones)
	famGrp.POST("/children/:childId/milestones", h.CreateChildMilestone)
	famGrp.POST("/children/:childId/milestones/:milestoneId/to-timeline", h.PromoteMilestoneToTimeline)
	famGrp.DELETE("/children/:childId/milestones/:milestoneId", h.DeleteChildMilestone)
	famGrp.GET("/children/:childId/health-records", h.ListChildHealthRecords)
	famGrp.POST("/children/:childId/health-records", h.CreateChildHealthRecord)
	famGrp.DELETE("/children/:childId/health-records/:recordId", h.DeleteChildHealthRecord)
	famGrp.POST("/children/:childId/emergency-contacts", h.AddEmergencyContact)
	famGrp.DELETE("/children/:childId/emergency-contacts/:contactId", h.DeleteEmergencyContact)
	famGrp.GET("/children/:childId/documents", h.ListChildDocuments)
	famGrp.POST("/children/:childId/documents", h.CreateChildDocument)
	famGrp.DELETE("/children/:childId/documents/:docId", h.DeleteChildDocument)
	famGrp.POST("/children/:childId/supplies", h.UpsertChildSupply)
	famGrp.PUT("/children/:childId/supplies/:supplyId", h.AdjustChildSupply)
	famGrp.POST("/children/:childId/supplies/:supplyId/to-shopping", h.SendSupplyToShopping)
	famGrp.DELETE("/children/:childId/supplies/:supplyId", h.DeleteChildSupply)
	famGrp.GET("/children/:childId/expenses", h.ListChildExpenses)
	famGrp.POST("/children/:childId/expenses", h.CreateChildExpense)
	famGrp.GET("/children/:childId/export.pdf", h.ExportChildDoctorPDF)

	// Si Kecil (Tahap 3: Notifikasi, Pengingat & Timer Aktif)
	famGrp.GET("/children/:childId/reminders", h.ListChildReminders)
	famGrp.POST("/children/:childId/reminders", h.CreateChildReminder)
	famGrp.PUT("/children/:childId/reminders/:reminderId", h.UpdateChildReminder)
	famGrp.DELETE("/children/:childId/reminders/:reminderId", h.DeleteChildReminder)
	famGrp.POST("/children/:childId/reminders/:reminderId/action", h.ActOnChildReminder)
	famGrp.POST("/children/:childId/timers/start", h.StartChildTimer)
	famGrp.POST("/children/:childId/timers/stop", h.StopChildTimer)
	famGrp.POST("/notifications/evaluate", h.EvaluateFamilyAlerts)

	// Ibadah (Tahap 2: Target Khatam Bersama)
	famGrp.GET("/ibadah/khatam", h.GetFamilyKhatam)
	famGrp.PUT("/ibadah/khatam", h.SaveFamilyKhatam)
	famGrp.POST("/ibadah/khatam/juz/:juz", h.ToggleFamilyKhatamJuz)

	// Database Backup & Google Drive Sync
	famGrp.GET("/backup/status", h.GetBackupStatus)
	famGrp.GET("/backup/gdrive/auth-url", h.GetGDriveAuthURL)
	famGrp.PUT("/backup/config", h.UpdateBackupConfig)
	famGrp.DELETE("/backup/gdrive/disconnect", h.DisconnectGDrive)
	famGrp.POST("/backup/run", h.RunManualBackup)
	famGrp.GET("/backup/download", h.DownloadDatabaseBackup)
	famGrp.POST("/backup/inspect", h.InspectBackupFile)
	famGrp.POST("/backup/restore/drive", h.RestoreBackupFromDrive)
	famGrp.POST("/backup/restore/upload", h.RestoreBackupFromUpload)

	return r
}
