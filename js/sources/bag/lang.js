// BAG source texts: [English, Dutch, Turkish] (see core/i18n.js). BAG attribute names and BAG status values stay as
// published (Dutch); these are their descriptions. The Turkish texts are a first draft.
import { addTranslationRows } from '../../core/i18n.js';

addTranslationRows([
  ['Buildings & units (panden, verblijfsobjecten) · via PDOK', 'Panden & verblijfsobjecten · via PDOK', 'Binalar & birimler (panden, verblijfsobjecten) · PDOK üzerinden'],
  ['Dataset & metadata', 'Dataset & metadata', 'Veri seti & üst veri'],
  ['Licence: Public Domain Mark 1.0', 'Licentie: Public Domain Mark 1.0', 'Lisans: Public Domain Mark 1.0'],
  ['BAG, Kadaster (public domain)', 'BAG, Kadaster (publiek domein)', 'BAG, Kadaster (kamu malı)'],
  // use categories (gebruiksdoel)
  ['Residential', 'Wonen', 'Konut'],
  ['Residential + other', 'Wonen + overig', 'Konut + diğer'],
  ['Office', 'Kantoor', 'Ofis'],
  ['Retail', 'Winkel', 'Perakende'],
  ['Industry', 'Industrie', 'Sanayi'],
  ['Assembly', 'Bijeenkomst', 'Toplanma'],
  ['Education / health', 'Onderwijs / zorg', 'Eğitim / sağlık'],
  ['Other / no units', 'Overig / geen verblijfsobjecten', 'Diğer / birim yok'],
  // status
  ['In use', 'In gebruik', 'Kullanımda'],
  ['In use (not surveyed)', 'In gebruik (niet ingemeten)', 'Kullanımda (ölçülmemiş)'],
  ['Renovation', 'Verbouwing', 'Tadilat'],
  ['Under construction', 'Bouw gestart', 'İnşaat hâlinde'],
  ['Building permit', 'Bouwvergunning verleend', 'Yapı ruhsatı verildi'],
  ['Demolition permit', 'Sloopvergunning verleend', 'Yıkım ruhsatı verildi'],
  ['Out of use', 'Buiten gebruik', 'Kullanım dışı'],
  // colour features and the Selected tab
  ['Construction year', 'Bouwjaar', 'İnşa yılı'],
  ['3DBAG oorspronkelijkbouwjaar where the 3D tiles carry it', '3DBAG oorspronkelijkbouwjaar waar de 3D-tegels dat bevatten', '3D karolarda varsa 3DBAG oorspronkelijkbouwjaar'],
  ['Units per building (verblijfsobjecten)', 'Verblijfsobjecten per pand', 'Bina başına birim (verblijfsobjecten)'],
  ['Use (gebruiksdoel)', 'Gebruiksdoel', 'Kullanım (gebruiksdoel)'],
  ['Status', 'Status', 'Durum'],
  ['Use', 'Gebruiksdoel', 'Kullanım'],
  ['Units', 'Verblijfsobjecten', 'Birimler'],
  ['Floor area, total (m²)', 'Gebruiksoppervlakte, totaal (m²)', 'Kullanım alanı, toplam (m²)'],
  ['sum over the verblijfsobjecten', 'som over de verblijfsobjecten', 'verblijfsobjecten üzerinden toplam'],
  ['Floor area per unit (m²)', 'Gebruiksoppervlakte per verblijfsobject (m²)', 'Birim başına kullanım alanı (m²)'],
  ['sum ÷ number of verblijfsobjecten', 'som ÷ aantal verblijfsobjecten', 'toplam ÷ verblijfsobjecten sayısı'],
  // notes
  ['BAG source is switched off: “{name}” shows as no value.', 'De BAG-bron staat uit: “{name}” toont geen waarde.', 'BAG kaynağı kapalı: “{name}” değersiz görünür.'],
  ['Zoom in below ~{km} km to load BAG attributes for “{name}”.', 'Zoom in tot onder ~{km} km om BAG-attributen voor “{name}” te laden.', '“{name}” için BAG özniteliklerini yüklemek üzere ~{km} km altına yakınlaştırın.'],
  ['{n} BAG buildings with attributes loaded (loading…).', '{n} BAG-panden met attributen geladen (bezig met laden…).', 'Öznitelikleriyle {n} BAG binası yüklendi (yükleniyor…).'],
  ['{n} BAG buildings with attributes loaded.', '{n} BAG-panden met attributen geladen.', 'Öznitelikleriyle {n} BAG binası yüklendi.'],
  ['BAG source is switched off.', 'De BAG-bron staat uit.', 'BAG kaynağı kapalı.'],
  ['BAG attributes load when you zoom in below ~{km} km with a BAG colour feature (or the year filter) selected.', 'BAG-attributen worden geladen als je inzoomt tot onder ~{km} km met een BAG-kleurkenmerk (of het jaarfilter) gekozen.', 'Bir BAG renk özelliği (veya yıl filtresi) seçiliyken ~{km} km altına yakınlaştırdığınızda BAG öznitelikleri yüklenir.'],
]);