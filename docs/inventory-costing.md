# Pelacakan Inventori dan HPP Produk

Manajemen stok produk memiliki tiga mode: `UNTRACKED`, `MANUAL`, dan `INVENTORY`.
Opsi modifier tetap menggunakan pengaturan independen `trackInventory` dan
`inventoryPolicy`. Komposisi bahan produk bersifat opsional. Setiap bahan yang
dikonfigurasi harus mengacu pada item inventori milik organisasi produk dan
memiliki kuantitas positif. Item inventori dan kuantitas pada modifier harus
dikonfigurasi secara berpasangan; mengaktifkan `trackInventory` tanpa item
inventori adalah tidak valid.

`UNTRACKED` berarti ketersediaan produk tidak dibatasi dan mengembalikan
`stock: null`. `MANUAL` memerlukan nilai stok integer yang tidak negatif.
Pembuatan order mengurangi counter tersebut, termasuk untuk order `UNPAID`,
dan menolak item jika kuantitas teragregasi melebihi stok tersedia. Aturan ini
selalu ketat dan tidak menggunakan `inventoryPolicy`. Edit atau delete pada
order `UNPAID` mengembalikan pengurangan manual sebelumnya sebelum menerapkan
kuantitas baru. Perubahan stok manual dilindungi oleh lock pada row produk dan
conditional update.

`INVENTORY` menghitung stok produk dari komposisi bahan dan lot inventori.
Kuantitas bahan produk hanya dikurangi pada mode ini. Produk lama yang memiliki
`trackInventory: true` dimigrasikan ke `INVENTORY`; produk lainnya dimigrasikan
ke `UNTRACKED`.

## Perilaku Order

Pembuatan order menyelesaikan produk aktif dan opsi modifier aktif dalam satu
transaksi `Serializable`. Sistem membuat snapshot harga, HPP per unit dari
resep, cost status, dan pengaturan inventori modifier, lalu menerapkan konsumsi
stok yang dilacak dalam transaksi yang sama. Pelacakan modifier tidak bergantung
pada mode stok produk.

Stok order `UNPAID` sudah dikurangi saat dibuat; `mark as paid` tidak mengurangi
stok lagi. Update pada order `UNPAID` mengembalikan pengurangan stok manual dan
pergerakan lot sebelumnya, lalu menerapkan kebutuhan terbaru secara atomik.
Delete pada order `UNPAID` mengembalikan stok manual dan mutasi lot bersih.
Pengembalian lot dicatat sebagai transaksi inventori `RETURN`; snapshot order
item mencatat kuantitas stok manual yang dikurangi.

Seluruh kebutuhan dari resep dan modifier yang dilacak diagregasi per item
inventori lalu dialokasikan FIFO berdasarkan `(receivedAt, id)`. Row item
inventori dikunci berdasarkan urutan ID, lot diperbarui secara kondisional,
dan transaksi menggunakan isolasi `Serializable`. Pemeriksaan `STRICT` yang
gagal akan rollback seluruh order.

## Policies dan Shortage

- `STRICT` mewajibkan permintaan ter-lacak dengan policy ketat tidak boleh
  melebihi jumlah remaining quantity bersih item inventori. Sumber ketat
  dialokasikan terlebih dahulu; sumber `ALLOW_NEGATIVE` untuk item yang sama
  dapat memakai sisa permintaan dan membuat shortage.
- `ALLOW_NEGATIVE` mengizinkan shortage. Lot positif yang tersedia dikonsumsi
  FIFO; sisa shortage dibebankan ke lot tertua berdasarkan `(receivedAt, id)`.
  Jika item belum memiliki lot, sistem membuat shortage lot berkuantitas nol
  dengan `remainingQuantity` negatif dan cost tidak diketahui. Shortage tetap
  terlihat pada total stok dan transaksi inventori.

Manual lot editor tetap memakai absolute stock adjustment: sistem menulis
`remainingQuantity` sesuai input dan mencatat selisih bertanda sebagai transaksi
`ADJUSTMENT_IN` atau `ADJUSTMENT_OUT`. Penyesuaian tersebut tidak menghapus
shortage order atau riwayat transaksi, dan validasi tetap menolak kuantitas manual
negatif.

## Costing

Costing bersifat read-only kecuali alokasi stok yang dilakukan untuk produk
`INVENTORY` atau modifier ter-lacak. Cost komponen produk dihitung ketika
dikonfigurasi, termasuk untuk produk `UNTRACKED` dan `MANUAL`. Modifier yang
terhubung ke item inventori tetap berkontribusi pada cost meskipun tracking
dinonaktifkan; modifier tanpa item inventori tidak memiliki inventory-derived
cost.

FIFO menggunakan `InventoryLot.unitCost`. Tracked allocation memakai lot dan
kuantitas yang sama dengan stock deduction. Sumber yang tidak dilacak memakai
FIFO cost estimate read-only tanpa reserve atau mutasi stok. Jika salah satu
sumber tidak dapat dihitung penuh dari lot yang tersedia, termasuk shortage
tanpa lot, order item memiliki `costingStatus: UNKNOWN` dan `unitCost: null`;
sebaliknya statusnya `CALCULATED`, termasuk cost nol yang valid.

Order item historis menyimpan snapshot unit cost ketika konfigurasi produk atau
cost lot berubah. Gross profit dilaporkan sebagai `null` untuk periode yang
memiliki paid item dengan cost `UNKNOWN`. Row order item lama dimigrasikan sebagai
`UNKNOWN` karena schema sebelumnya tidak dapat membedakan cost nol yang valid
dari cost yang tidak tersedia.

## API Fields

Create dan update produk menerima `stockManagement`, `stock`, dan
`inventoryPolicy`. `stock` wajib saat create atau switch ke `MANUAL`, dan hanya
dapat dikirim ketika effective mode adalah `MANUAL`. Nilainya dikembalikan sebagai
`null` untuk `UNTRACKED`, counter yang dikonfigurasi untuk `MANUAL`, dan kuantitas
turunan dari bahan untuk `INVENTORY`. `productIngredients` dapat dihilangkan pada
create.

Create dan update modifier option tetap menerima `trackInventory` dan
`inventoryPolicy`. Response order item menambahkan `costingStatus`, sedangkan
`unitCost` nullable jika cost tidak diketahui. Gross-profit field pada overview
nullable jika periode yang dipilih memiliki unknown cost.
