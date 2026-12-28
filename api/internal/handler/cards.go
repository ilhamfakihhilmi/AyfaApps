package handler

import "ayfa-api/internal/domain"

var DefaultConversationCards = []domain.ConversationCard{
	// Keuangan (5)
	{ID: "cc-1", Category: "Keuangan", Question: "Pengeluaran mana bulan ini yang paling bikin kita merasa puas dan lega?", Tip: "Apresiasi keputusan finansial baik sebelum mengevaluasi yang boros."},
	{ID: "cc-2", Category: "Keuangan", Question: "Kalau ada rezeki tambahan Rp 5 juta hari ini, 3 hal apa yang ingin kita prioritaskan bersama?", Tip: "Dengarkan dulu keinginan masing-masing tanpa langsung menyela."},
	{ID: "cc-11", Category: "Keuangan", Question: "Kebiasaan belanja kecil apa yang sebenarnya mudah kita rem tanpa mengurangi rasa nyaman?", Tip: "Mulai dari satu kebiasaan kecil dulu minggu ini."},
	{ID: "cc-12", Category: "Keuangan", Question: "Apakah porsi tabungan, dana darurat, dan hiburan kita saat ini sudah terasa seimbang?", Tip: "Ingat, anggaran dibuat untuk menenangkan, bukan menekan."},
	{ID: "cc-13", Category: "Keuangan", Question: "Bagaimana cara paling nyaman buat kita berdiskusi soal uang tanpa saling menyalahkan?", Tip: "Sepakati waktu tenang, misalnya sambil minum teh di akhir pekan."},

	// Impian (5)
	{ID: "cc-3", Category: "Impian", Question: "Seperti apa suasana rumah ideal kita 5 tahun lagi?", Tip: "Bahas kenyamanan, ritme harian, dan waktu bersama keluarga."},
	{ID: "cc-4", Category: "Impian", Question: "Pengalaman liburan keluarga kecil apa yang paling ingin kita wujudkan tahun depan?", Tip: "Catat di menu Goal supaya bisa ditabung pelan-pelan."},
	{ID: "cc-14", Category: "Impian", Question: "Keterampilan atau hobi baru apa yang ingin kita pelajari atau coba bersama?", Tip: "Tidak harus mahal — cukup konsisten 30 menit seminggu."},
	{ID: "cc-15", Category: "Impian", Question: "Tradisi keluarga kecil apa yang ingin selalu dikenang anak kita saat dewasa nanti?", Tip: "Mulai dari ritual sederhana seperti makan malam bareng atau cerita sebelum tidur."},
	{ID: "cc-16", Category: "Impian", Question: "Target besar apa yang paling ingin kita rayakan bersama di akhir tahun ini?", Tip: "Pecah jadi 1 langkah kecil untuk bulan ini."},

	// Apresiasi (5)
	{ID: "cc-5", Category: "Apresiasi", Question: "Satu hal kecil apa yang aku lakukan minggu ini yang bikin harimu terasa lebih ringan?", Tip: "Sebutkan spesifik agar pasangan merasa benar-benar terlihat."},
	{ID: "cc-6", Category: "Apresiasi", Question: "Momen mana dari perjalanan kita berdua yang paling sering bikin kamu tersenyum sendiri?", Tip: "Boleh simpan ceritanya di Love Timeline."},
	{ID: "cc-17", Category: "Apresiasi", Question: "Sifat atau kekuatan apa dari pasangan yang paling kamu kagumi akhir-akhir ini?", Tip: "Katakan langsung dengan tulus sambil menatap matanya."},
	{ID: "cc-18", Category: "Apresiasi", Question: "Terima kasih paling tulus apa yang belum sempat kamu ucapkan minggu ini?", Tip: "Tulis juga ke tab Jurnal supaya bisa dibaca lagi saat lelah."},
	{ID: "cc-19", Category: "Apresiasi", Question: "Pengorbanan kecil apa dariku yang sebenarnya selalu kamu sadari dan hargai?", Tip: "Rasa diakui sering jauh lebih berharga daripada hadiah."},

	// Refleksi (5)
	{ID: "cc-7", Category: "Refleksi", Question: "Ada beban pikiran atau rasa lelah minggu ini yang belum sempat kamu ceritakan?", Tip: "Fokus mendengarkan dan memvalidasi, bukan langsung memberi solusi."},
	{ID: "cc-8", Category: "Refleksi", Question: "Bagaimana kita bisa membuat pembagian tugas rumah terasa lebih adil dan tenang?", Tip: "Tulis kesepakatan kecil di daftar To-Do bersama."},
	{ID: "cc-20", Category: "Refleksi", Question: "Saat kita berbeda pendapat, apa hal yang paling membantu hatimu merasa lebih tenang?", Tip: "Sepakati 'jeda 10 menit' kalau obrolan mulai memanas."},
	{ID: "cc-21", Category: "Refleksi", Question: "Kapan terakhir kali kamu merasa benar-benar didengarkan tanpa dihakimi?", Tip: "Tanyakan apa yang pasangan butuhkan: didengarkan atau dibantu cari solusi."},
	{ID: "cc-22", Category: "Refleksi", Question: "Hal apa yang bisa aku kurangi atau hentikan supaya kamu merasa lebih dihargai?", Tip: "Terima jawabannya dengan lapang dada tanpa membela diri dulu."},

	// Seru (5)
	{ID: "cc-9", Category: "Seru", Question: "Kalau besok kita punya 6 jam bebas tanpa agenda dan tanpa layar, mau ngapain?", Tip: "Jadwalkan satu ide terdekat di Kalender!"},
	{ID: "cc-10", Category: "Seru", Question: "Menu makan malam rumahan atau jajanan apa yang selalu berhasil bikin mood kamu naik?", Tip: "Masukkan bahannya ke Daftar Belanja."},
	{ID: "cc-23", Category: "Seru", Question: "Kalau kita bikin 'kencan hemat' di rumah akhir pekan ini, konsep apa yang paling seru?", Tip: "Misalnya masak menu baru, nonton film lawas, atau piknik di ruang tengah."},
	{ID: "cc-24", Category: "Seru", Question: "Momen paling lucu atau konyol yang pernah kita alami berdua itu yang mana?", Tip: "Ceritakan ulang detail kecilnya — tertawa bareng itu obat lelah terbaik."},
	{ID: "cc-25", Category: "Seru", Question: "Lagu, film, atau tempat mana yang langsung mengingatkanmu pada masa awal kita kenal?", Tip: "Putar lagunya sambil ngobrol santai malam ini."},

	// Keluarga (5)
	{ID: "cc-26", Category: "Keluarga", Question: "Bagaimana cara kita tetap menjaga waktu berdua di tengah kesibukan rumah & anak?", Tip: "Cukup 15 menit ngobrol tanpa HP setiap malam sebelum tidur."},
	{ID: "cc-27", Category: "Keluarga", Question: "Nilai kebaikan utama apa yang paling ingin kita teladankan di rumah setiap hari?", Tip: "Anak lebih banyak meniru sikap kita dibanding kata-kata kita."},
	{ID: "cc-28", Category: "Keluarga", Question: "Kapan terakhir kali kita menyapa atau menjadwalkan waktu untuk orang tua & keluarga besar?", Tip: "Catat rencana kunjungan atau telepon di Kalender."},
	{ID: "cc-29", Category: "Keluarga", Question: "Bagaimana caramu mengisi ulang energi saat peran sebagai suami/istri/orang tua terasa berat?", Tip: "Bantu pasangan mendapatkan waktu istirahat pribadi secara bergantian."},
	{ID: "cc-30", Category: "Keluarga", Question: "Satu doa terbaik apa yang ingin kita aminkan bersama untuk keluarga kecil kita malam ini?", Tip: "Tutup obrolan dengan doa bersama dan pelukan hangat."},
}
