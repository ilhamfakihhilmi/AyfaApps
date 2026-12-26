package handler

import "ayfa-api/internal/domain"

var DefaultConversationCards = []domain.ConversationCard{
	{ID: "cc-1", Category: "Keuangan", Question: "Pengeluaran mana bulan ini yang paling bikin kita merasa puas dan lega?", Tip: "Apresiasi keputusan finansial baik sebelum mengevaluasi yang boros."},
	{ID: "cc-2", Category: "Keuangan", Question: "Kalau ada rezeki tambahan Rp 5 juta hari ini, 3 hal apa yang ingin kita prioritaskan bersama?", Tip: "Dengarkan dulu keinginan masing-masing tanpa langsung menyela."},
	{ID: "cc-3", Category: "Impian", Question: "Seperti apa suasana rumah ideal kita 5 tahun lagi?", Tip: "Bahas kenyamanan, ritme harian, dan waktu bersama keluarga."},
	{ID: "cc-4", Category: "Impian", Question: "Pengalaman liburan keluarga kecil apa yang paling ingin kita wujudkan tahun depan?", Tip: "Catat di menu Goal supaya bisa ditabung pelan-pelan."},
	{ID: "cc-5", Category: "Apresiasi", Question: "Satu hal kecil apa yang aku lakukan minggu ini yang bikin harimu terasa lebih ringan?", Tip: "Sebutkan spesifik agar pasangan merasa benar-benar terlihat."},
	{ID: "cc-6", Category: "Apresiasi", Question: "Momen mana dari perjalanan kita berdua yang paling sering bikin kamu tersenyum sendiri?", Tip: "Boleh simpan ceritanya di Love Timeline."},
	{ID: "cc-7", Category: "Refleksi", Question: "Ada beban pikiran atau rasa lelah minggu ini yang belum sempat kamu ceritakan?", Tip: "Fokus mendengarkan dan memvalidasi, bukan langsung memberi solusi."},
	{ID: "cc-8", Category: "Refleksi", Question: "Bagaimana kita bisa membuat pembagian tugas rumah terasa lebih adil dan tenang?", Tip: "Tulis kesepakatan kecil di daftar To-Do bersama."},
	{ID: "cc-9", Category: "Seru", Question: "Kalau besok kita punya 6 jam bebas tanpa agenda dan tanpa layar, mau ngapain?", Tip: "Jadwalkan satu ide terdekat di Kalender!"},
	{ID: "cc-10", Category: "Seru", Question: "Menu makan malam rumahan atau jajanan apa yang selalu berhasil bikin mood kamu naik?", Tip: "Masukkan bahannya ke Daftar Belanja."},
}
