// Keep the English question as the key so older saved reviews can use the same translation.
export const practiceId = new Map<string, { prompt: string; hint: string }>([
  ["Which two things does a cell take in to start respiration?", {
    prompt: "Dua zat apa yang diperlukan sel untuk memulai respirasi?",
    hint: "Respirasi dimulai dengan glukosa dari makanan dan oksigen yang kamu hirup.",
  }],
  ["Where in the cell is most of the energy released?", {
    prompt: "Di bagian sel mana sebagian besar energi dilepaskan?",
    hint: "Di mitokondria, yang sering disebut pusat energi sel.",
  }],
  ["Which molecule stores the energy the cell can spend?", {
    prompt: "Molekul apa yang menyimpan energi yang bisa digunakan sel?",
    hint: "ATP menyimpan energi yang digunakan sel untuk bergerak, tumbuh, dan memperbaiki diri.",
  }],
  ["Which two waste products are left over?", {
    prompt: "Apa saja dua zat sisa respirasi?",
    hint: "Karbon dioksida yang kamu embuskan dan air.",
  }],
  ["What happens to glucose in the cytoplasm, before the mitochondria?", {
    prompt: "Apa yang terjadi pada glukosa di sitoplasma sebelum tahap di mitokondria?",
    hint: "Di sitoplasma, glukosa dipecah menjadi piruvat. Tahap pertama ini disebut glikolisis.",
  }],
  ["How is power divided in many democracies?", {
    prompt: "Bagaimana kekuasaan dibagi di banyak negara demokrasi?",
    hint: "Kekuasaan dibagi menjadi tiga cabang, yaitu legislatif, eksekutif, dan yudikatif.",
  }],
  ["Which branch makes the laws?", {
    prompt: "Cabang kekuasaan mana yang membuat undang-undang?",
    hint: "Lembaga legislatif seperti parlemen atau kongres membuat undang-undang.",
  }],
  ["What does the executive branch do with the laws?", {
    prompt: "Apa peran lembaga eksekutif terhadap undang-undang?",
    hint: "Lembaga eksekutif yang dipimpin presiden atau perdana menteri menjalankan undang-undang.",
  }],
  ["What do the courts do with the laws?", {
    prompt: "Apa peran pengadilan terhadap undang-undang?",
    hint: "Pengadilan menafsirkan undang-undang dan menilai kesesuaiannya dengan konstitusi.",
  }],
  ["Name one way a branch can limit another branch.", {
    prompt: "Sebutkan satu cara suatu cabang kekuasaan membatasi cabang lainnya.",
    hint: "Presiden bisa memveto rancangan undang-undang, legislatif bisa membatalkan veto, dan pengadilan bisa membatalkan undang-undang.",
  }],
  ["Why do democracies use checks and balances?", {
    prompt: "Mengapa demokrasi memerlukan pengawasan dan keseimbangan antarlembaga?",
    hint: "Tujuannya agar tidak ada satu cabang kekuasaan yang terlalu kuat.",
  }],
  ["What is electric current?", {
    prompt: "Apa itu arus listrik?",
    hint: "Arus adalah aliran muatan listrik yang dibawa elektron melalui rangkaian.",
  }],
  ["What does voltage do to the current?", {
    prompt: "Apa pengaruh tegangan terhadap arus?",
    hint: "Tegangan mendorong arus mengalir di dalam rangkaian.",
  }],
  ["What does resistance do to the current?", {
    prompt: "Apa pengaruh hambatan terhadap arus listrik?",
    hint: "Hambatan memperlambat aliran arus seperti pipa sempit memperlambat aliran air.",
  }],
  ["How do voltage, current, and resistance connect in Ohm's law?", {
    prompt: "Bagaimana hubungan tegangan, arus, dan hambatan menurut hukum Ohm?",
    hint: "Tegangan sama dengan arus dikalikan hambatan, V = I × R.",
  }],
  ["If the voltage stays the same and the resistance goes up, what happens to the current?", {
    prompt: "Jika tegangan tetap dan hambatan bertambah, apa yang terjadi pada arus?",
    hint: "Arus berkurang. Semakin besar hambatan, semakin kecil arus.",
  }],
]);
