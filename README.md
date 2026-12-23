# Job Tracker

LinkedIn başvurularını yerel bir SQLite veritabanına aktaran ve tarayıcıdan takip etmeyi sağlayan kişisel başvuru takip uygulaması. ASP.NET Core 11, React ve TypeScript ile geliştirildi. Arayüz Vite ile derlenir, LinkedIn taraması Playwright veya isteğe bağlı Chrome uzantısıyla yapılır.

![Job Tracker ana ekranı](docs/screenshot.png)

*Ekran görüntüsünde kurgusal başvuru verileri kullanılmıştır.*

## Özellikler

- LinkedIn başvurularını önizleyerek aktarabilir, elle başvuru ekleyebilir ve kayıtları düzenleyebilir veya silebilirsiniz.
- Başvuru durumlarını, LinkedIn'deki görüntülenme ve CV indirme bildirimlerinden ayrı takip edebilirsiniz.
- Başvuru hareketini, durumları, şehirleri ve çalışma modellerini grafiklerde görebilirsiniz.
- Başvuruları şirket veya pozisyona göre arayabilir, şehir, çalışma modeli ve duruma göre filtreleyebilirsiniz.
- “Istanbul, Türkiye” ve “Greater Istanbul” gibi konumlar grafik ve filtrede İstanbul altında birleşir. Özgün konum kayıt üzerinde saklanır.

## Çalıştırma

### Kaynak koddan

Gereksinimler **.NET 11 SDK** ve **Node.js 24 (npm ile birlikte)**. Depoyu klonladıktan sonra proje kökünde çalıştırın.

```sh
dotnet run --project server
```

İlk çalıştırmada NuGet ve npm bağımlılıkları indirilir. ASP.NET Core derlenen React arayüzünü ve API'yi aynı adresten sunar. Tarayıcıda [localhost:5080](http://localhost:5080) adresini açın. Sunucuyu durdurmak için `Ctrl+C` kullanın.

Kaynak koddan çalıştırma Windows'ta doğrulandı. macOS ve Linux üzerinde henüz test edilmedi.

### Windows x64 EXE

Windows'ta proje kökünden PowerShell ile yayın alın. Derleme için yukarıdaki SDK ve Node.js gereksinimleri geçerlidir.

```powershell
.\publish.ps1
.\release\JobTracker.exe
```

Oluşan EXE, çalıştırıldığı bilgisayarda .NET veya Node.js kurulumu gerektirmez. [localhost:5080](http://localhost:5080) adresini açın. Windows'ta iki yöntem aynı varsayılan veritabanını kullanır. Yöntem değiştirirken çalışan sunucuyu kapatın.

EXE konsol penceresi açmadan arka planda çalışır. Sunucuyu durdurmak için Görev Yöneticisi'nde **JobTracker** işlemini sonlandırın. Tarayıcı sekmesini kapattığınızda sunucu çalışmaya devam eder.

## LinkedIn’den aktarım

1. **LinkedIn’den aktar → Kalıcı profille tara** seçeneğini kullanın. Playwright ayrı bir tarayıcı profili açar. Standart konumda kurulu Chrome kullanılır. Chrome yoksa Edge denenir.
2. İlk taramada açılan pencerede LinkedIn hesabınıza giriş yapın. Gerekirse **Job Tracker → Applied (Başvurulanlar)** sekmesini açın. Sonraki taramalar oturum geçerli olduğu sürece aynı profili kullanır.
3. Önizlemeyi kontrol edin ve aktarılacak başvuruları kaydedin. Başvuru tarihi isteğe bağlıdır. LinkedIn'in göreli tarihleri yaklaşık olarak hesaplanır.

Normal tarama ilk kayıtlı ilana ulaştığında durur. Daha eski ilanları kontrol etmek veya kayıtlı ilanların eksik konum, çalışma modeli ve etkinlik bilgilerini yenilemek için **Eski kayıtları da kontrol et (tam tarama)** seçeneğini kullanın. İlan kimliği veya şirket/pozisyon eşleşmesi, aynı ilanın yeniden eklenmesini önler.

Mevcut Chrome oturumunuzla taramak için `chrome://extensions` sayfasında **Geliştirici modu → Paketlenmemiş öğe yükle** üzerinden [chrome-extension](chrome-extension/) klasörünü seçin. Aynı Chrome profilinde Job Tracker sayfasını yenileyin ve aktarım penceresinde **Mevcut Chrome oturumu (uzantı)** yöntemini seçin. Uzantı, 5080 portundaki yerel uygulama sayfasından başlatılır.

LinkedIn otomatik veri toplamayı yasaklar ve hesabı kısıtlayabilir. Sayfa yapısı değişirse tarama eksik sonuç verebilir. [LinkedIn’in otomatik etkinlik açıklaması](https://www.linkedin.com/help/linkedin/answer/a1341543)

## Veri saklama

Windows'ta başvurular `%LOCALAPPDATA%\JobTracker\applications.db` dosyasında, Playwright profili ise aynı dizindeki `BrowserProfiles` klasöründe saklanır. Bu profil LinkedIn oturumunu içerebilir. Depoya yüklemeyin. Farklı bir veri dizini kullanmak için sunucuya `--DataDirectory` parametresi verilebilir.

Bir başvuruyu silmek yerel kaydı kaldırır. **Tümünü sil** seçeneği filtrelerin gizlediği kayıtları da kapsar. Silinen bir LinkedIn başvurusu sonraki taramalarda yeniden içe aktarılabilir.

## Geliştirme ve test

- [client/](client/) React arayüzü
- [server/](server/) ASP.NET Core API, SQLite ve Playwright aktarımı
- [chrome-extension/](chrome-extension/) İsteğe bağlı Chrome uzantısı

Arayüzü geliştirirken sunucu çalışıyorsa ikinci terminalde `npm run dev --prefix client` komutunu kullanabilirsiniz. Vite, API isteklerini `localhost:5080` adresine yönlendirir.

```powershell
npm run lint --prefix client
.\publish.ps1
.\smoke-test.ps1
$check = Start-Process .\release\JobTracker.exe -ArgumentList '--check-linkedin' -Wait -PassThru
if ($check.ExitCode -ne 0) { throw 'LinkedIn testi başarısız.' }
node test-optional-dates.cjs
```

Windows testleri geçici SQLite veritabanları kullanır. `--check-linkedin` örnek LinkedIn kartlarıyla Playwright taramasını sınar. Tarayıcı entegrasyon testi için Microsoft Edge kurulu olmalıdır.

## Lisans

[MIT](LICENSE)
