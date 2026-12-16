// Match LinkedIn's Turkish and English spellings without changing the stored location.
function key(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i')
}

const provinces = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Amasya', 'Ankara', 'Antalya', 'Artvin',
  'Aydın', 'Balıkesir', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale',
  'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum',
  'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkari', 'Hatay', 'Isparta', 'Mersin',
  'İstanbul', 'İzmir', 'Kars', 'Kastamonu', 'Kayseri', 'Kırklareli', 'Kırşehir', 'Kocaeli',
  'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Kahramanmaraş', 'Mardin', 'Muğla', 'Muş',
  'Nevşehir', 'Niğde', 'Ordu', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas',
  'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Şanlıurfa', 'Uşak', 'Van', 'Yozgat', 'Zonguldak',
  'Aksaray', 'Bayburt', 'Karaman', 'Kırıkkale', 'Batman', 'Şırnak', 'Bartın', 'Ardahan',
  'Iğdır', 'Yalova', 'Karabük', 'Kilis', 'Osmaniye', 'Düzce',
]
const names = new Map(provinces.map(name => [key(name), name]))

export function cityLabel(location?: string | null) {
  const raw = location?.trim().replace(/\s+/g, ' ')
  if (!raw) return 'Belirtilmemiş'
  const parts = raw.split(/\s*[,/]\s*/).filter(Boolean)
  if (/^(turkey|turkiye|tr)$/.test(key(parts.at(-1) ?? ''))) parts.pop()
  if (!parts.length) return 'Türkiye'
  const cities = parts.map(part => part.replace(/^Greater /i, '')
    .replace(/ (?:Metropolitan Area|Metro Area|Area|Province|İli|Ili|ve Çevresi)$/iu, '').trim())
  // In "Kadıköy, İstanbul, Türkiye" the province follows the district.
  return names.get(key(cities.at(-1)!)) ?? names.get(key(cities[0])) ?? cities[0]
}
