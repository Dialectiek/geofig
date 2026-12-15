// 3DBAG source texts: [English, Dutch, Turkish] (see core/i18n.js). 3DBAG attribute names (b3_…) stay as published;
// these are their descriptions. The Turkish texts are a first draft.
import { addTranslationRows } from '../../core/i18n.js';

addTranslationRows([
  ['3D building models (3D Tiles) · v2025.09.03', '3D-gebouwmodellen (3D Tiles) · v2025.09.03', '3 boyutlu bina modelleri (3D Tiles) · v2025.09.03'],
  ['Website', 'Website', 'Web sitesi'],
  ['Documentation', 'Documentatie', 'Belgeler'],
  ['3DBAG by 3DGI and TU Delft (CC BY 4.0)', '3DBAG door 3DGI en TU Delft (CC BY 4.0)', '3DBAG: 3DGI ve TU Delft (CC BY 4.0)'],
  ['3DBAG unavailable', '3DBAG niet beschikbaar', '3DBAG kullanılamıyor'],
  // attribute descriptions
  ['Roof height, max (m)', 'Dakhoogte, max. (m)', 'Çatı yüksekliği, en yüksek (m)'],
  ['Roof height, median (m)', 'Dakhoogte, mediaan (m)', 'Çatı yüksekliği, medyan (m)'],
  ['Roof height, 70th pct (m)', 'Dakhoogte, 70e percentiel (m)', 'Çatı yüksekliği, 70. yüzdelik (m)'],
  ['Roof height, min (m)', 'Dakhoogte, min. (m)', 'Çatı yüksekliği, en düşük (m)'],
  ['Ground level (m NAP)', 'Maaiveldhoogte (m NAP)', 'Zemin kotu (m NAP)'],
  ['Ground area (m²)', 'Grondoppervlak (m²)', 'Taban alanı (m²)'],
  ['Flat roof area (m²)', 'Oppervlak plat dak (m²)', 'Düz çatı alanı (m²)'],
  ['Sloped roof area (m²)', 'Oppervlak schuin dak (m²)', 'Eğimli çatı alanı (m²)'],
  ['Outer wall area (m²)', 'Oppervlak buitenmuren (m²)', 'Dış duvar alanı (m²)'],
  ['Party wall area (m²)', 'Oppervlak scheidingsmuren (m²)', 'Ortak duvar alanı (m²)'],
  ['Storeys (estimate)', 'Bouwlagen (schatting)', 'Kat sayısı (tahmin)'],
  ['Roof type', 'Daktype', 'Çatı tipi'],
  ['Volume LoD2.2 (m³)', 'Volume LoD2.2 (m³)', 'Hacim LoD2.2 (m³)'],
  ['Volume LoD1.2 (m³)', 'Volume LoD1.2 (m³)', 'Hacim LoD1.2 (m³)'],
  ['Volume LoD1.3 (m³)', 'Volume LoD1.3 (m³)', 'Hacim LoD1.3 (m³)'],
  ['Construction year (3DBAG)', 'Bouwjaar (3DBAG)', 'İnşa yılı (3DBAG)'],
  ['3DBAG attributes', '3DBAG-attributen', '3DBAG öznitelikleri'],
  // settings and placement
  ['Level of detail', 'Detailniveau', 'Ayrıntı düzeyi'],
  ['3DBAG level of detail', '3DBAG-detailniveau', '3DBAG ayrıntı düzeyi'],
  ['About level of detail', 'Over het detailniveau', 'Ayrıntı düzeyi hakkında'],
  ['LoD 1.2 (blocks) is the lightest to load; LoD 1.3 adds roof height steps; LoD 2.2 has full roof shapes.', 'LoD 1.2 (blokken) laadt het lichtst; LoD 1.3 voegt hoogtesprongen in het dak toe; LoD 2.2 heeft volledige dakvormen.', 'LoD 1.2 (bloklar) en hafif yüklenendir; LoD 1.3 çatı yükseklik basamakları ekler; LoD 2.2 tam çatı biçimlerine sahiptir.'],
  ['Stand buildings on the map (auto height)', 'Gebouwen op de kaart zetten (automatische hoogte)', 'Binaları haritaya oturt (otomatik yükseklik)'],
  ['How the buildings were placed', 'Hoe de gebouwen zijn geplaatst', 'Binalar nasıl yerleştirildi'],
  ['Snap again to this view', 'Opnieuw uitlijnen op dit beeld', 'Bu görünüme yeniden hizala'],
  ['Auto height off: buildings at their stored heights.', 'Automatische hoogte uit: gebouwen op hun opgeslagen hoogte.', 'Otomatik yükseklik kapalı: binalar kayıtlı yüksekliklerinde.'],
  ['Snapped to the map: buildings shifted {m} m (drawn ground level from {n} buildings on screen).', 'Uitgelijnd op de kaart: gebouwen {m} m verschoven (getekende maaiveldhoogte van {n} gebouwen in beeld).', 'Haritaya hizalandı: binalar {m} m kaydırıldı (ekrandaki {n} binadan çizilen zemin kotu).'],
  ['Approximate height (no ground-level attribute in the tiles): shifted {m} m.', 'Geschatte hoogte (geen maaiveldattribuut in de tegels): {m} m verschoven.', 'Yaklaşık yükseklik (karolarda zemin kotu özniteliği yok): {m} m kaydırıldı.'],
  ['Approximate height (no buildings to snap to yet): shifted {m} m.', 'Geschatte hoogte (nog geen gebouwen om op uit te lijnen): {m} m verschoven.', 'Yaklaşık yükseklik (henüz hizalanacak bina yok): {m} m kaydırıldı.'],
  ['3DBAG buildings could not be loaded ({error}).', '3DBAG-gebouwen konden niet worden geladen ({error}).', '3DBAG binaları yüklenemedi ({error}).'],
  ['Loading 3DBAG buildings…', '3DBAG-gebouwen laden…', '3DBAG binaları yükleniyor…'],
  ['3DBAG buildings are not available right now.', '3DBAG-gebouwen zijn nu niet beschikbaar.', '3DBAG binaları şu anda kullanılamıyor.'],
]);