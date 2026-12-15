import './lang.js';
import { t } from '../../core/i18n.js';
// English descriptions of the raw CBS postcode fields (PC6 / PC4, as published via PDOK).
// The field names are CBS's own (Dutch); these are plain translations, shown under the name in the indicator
// picker, the autocomplete and the Selected tab. describeField(key) returns '' for a field it does not know.
// The English texts are the keys for the interface languages (core/i18n.js; Dutch and Turkish in ./lang.js).
//
// Most fields follow two patterns, so they are described from parts:
//   <facility>_aantal_binnen_<n>_km           number of <facilities> within <n> km (by road)
//   dichtstbijzijnde_<facility>_afstand_in_km distance to the nearest <facility> (km, by road)

// facility: [one, many]
const FACILITY = {
  apotheek: ['pharmacy', 'pharmacies'],
  attractiepark: ['amusement park', 'amusement parks'],
  basisonderwijs: ['primary school', 'primary schools'],
  bibliotheek: ['library', 'libraries'],
  bioscoop: ['cinema', 'cinemas'],
  brandweerkazerne: ['fire station', 'fire stations'],
  buitenschoolse_opvang: ['out-of-school childcare', 'out-of-school childcare locations'],
  cafe: ['café', 'cafés'],
  cafetaria: ['cafetaria (snack bar)', 'cafetarias (snack bars)'],
  grote_supermarkt: ['large supermarket', 'large supermarkets'],
  havo_vwo: ['HAVO/VWO school (senior general / pre-university secondary)', 'HAVO/VWO schools (senior general / pre-university secondary)'],
  hotel: ['hotel', 'hotels'],
  huisartsenpost: ['out-of-hours GP service', 'out-of-hours GP services'],
  huisartsenpraktijk: ['GP practice', 'GP practices'],
  kinderdagverblijf: ['day nursery', 'day nurseries'],
  kunstijsbaan: ['artificial ice rink', 'artificial ice rinks'],
  museum: ['museum', 'museums'],
  oprit_hoofdverkeersweg: ['on-ramp to a main road', 'on-ramps to main roads'],
  overstapstation: ['transfer train station', 'transfer train stations'],
  poppodium: ['pop music venue', 'pop music venues'],
  restaurant: ['restaurant', 'restaurants'],
  sauna: ['sauna', 'saunas'],
  theater: ['theatre', 'theatres'],
  treinstation: ['train station', 'train stations'],
  vmbo: ['VMBO school (pre-vocational secondary)', 'VMBO schools (pre-vocational secondary)'],
  voortgezet_onderwijs: ['secondary school', 'secondary schools'],
  warenhuis: ['department store', 'department stores'],
  winkels_ov_dagel_levensm: ['shop for other daily groceries', 'shops for other daily groceries'],
  ziekenhuis_excl_buitenpoli: ['hospital (excluding outpatient clinics)', 'hospitals (excluding outpatient clinics)'],
  ziekenhuis_incl_buitenpoli: ['hospital (including outpatient clinics)', 'hospitals (including outpatient clinics)'],
  zonnebank: ['tanning salon', 'tanning salons'],
  zwembad: ['swimming pool', 'swimming pools'],
};

const FIELDS = {
  // people and households
  aantal_inwoners: 'Number of residents',
  aantal_mannen: 'Number of men',
  aantal_vrouwen: 'Number of women',
  aantal_inwoners_0_tot_15_jaar: 'Residents aged 0 to 15',
  aantal_inwoners_15_tot_25_jaar: 'Residents aged 15 to 25',
  aantal_inwoners_25_tot_45_jaar: 'Residents aged 25 to 45',
  aantal_inwoners_45_tot_65_jaar: 'Residents aged 45 to 65',
  aantal_inwoners_65_jaar_en_ouder: 'Residents aged 65 and older',
  aantal_geboorten: 'Number of births',
  aantal_part_huishoudens: 'Number of private households',
  aantal_eenpersoonshuishoudens: 'Single-person households',
  aantal_meerpersoonshuishoudens_zonder_kind: 'Multi-person households without children',
  aantal_eenouderhuishoudens: 'Single-parent households',
  aantal_tweeouderhuishoudens: 'Two-parent households',
  gemiddelde_huishoudensgrootte: 'Average household size (persons)',
  aantal_personen_met_uitkering_onder_aowlft: 'People on benefits, below state pension (AOW) age',
  // origin
  percentage_geb_nederland_herkomst_nederland: 'Born in the Netherlands, Dutch origin (%)',
  percentage_geb_nederland_herkomst_overig_europa: 'Born in the Netherlands, origin elsewhere in Europe (%)',
  percentage_geb_nederland_herkomst_buiten_europa: 'Born in the Netherlands, origin outside Europe (%)',
  percentage_geb_buiten_nederland_herkomst_europa: 'Born outside the Netherlands, European origin (%)',
  percentage_geb_buiten_nederland_herkmst_buiten_europa: 'Born outside the Netherlands, origin outside Europe (%)',
  percentage_nederlandse_achtergrond: 'Dutch background (%, older CBS classification)',
  percentage_westerse_migr_achtergr: 'Western migration background (%, older CBS classification)',
  percentage_niet_westerse_migr_achtergr: 'Non-Western migration background (%, older CBS classification)',
  // housing
  aantal_woningen: 'Number of dwellings',
  aantal_meergezins_woningen: 'Multi-family dwellings (apartments)',
  aantal_niet_bewoonde_woningen: 'Unoccupied dwellings',
  aantal_huurwoningen_in_bezit_woningcorporaties: 'Rented dwellings owned by housing associations',
  percentage_koopwoningen: 'Owner-occupied dwellings (%)',
  percentage_huurwoningen: 'Rented dwellings (%)',
  gemiddelde_woz_waarde_woning: 'Average WOZ (property tax) value of dwellings (× €1,000)',
  aantal_woningen_bouwjaar_voor_1945: 'Dwellings built before 1945',
  aantal_woningen_bouwjaar_45_tot_65: 'Dwellings built 1945 to 1965',
  aantal_woningen_bouwjaar_65_tot_75: 'Dwellings built 1965 to 1975',
  aantal_woningen_bouwjaar_75_tot_85: 'Dwellings built 1975 to 1985',
  aantal_woningen_bouwjaar_85_tot_95: 'Dwellings built 1985 to 1995',
  aantal_woningen_bouwjaar_95_tot_05: 'Dwellings built 1995 to 2005',
  aantal_woningen_bouwjaar_05_tot_15: 'Dwellings built 2005 to 2015',
  aantal_woningen_bouwjaar_15_en_later: 'Dwellings built 2015 or later',
  // energy and income
  gemiddeld_gasverbruik_woning: 'Average gas use per dwelling (m³ per year)',
  gemiddeld_elektriciteitsverbruik_woning: 'Average electricity use per dwelling (kWh per year)',
  mediaan_inkomen_huishouden: 'Median household income (as a band of national percentiles)',
  gemiddeld_inkomen_huishouden: 'Average household income (× €1,000)',
};

export function describeField(key) {
  if (FIELDS[key]) return t(FIELDS[key]);
  const k = key.replace(/ziekenh_/, 'ziekenhuis_');   // CBS shortens some hospital fields
  let m = /^(.+)_aantal_binnen_(\d+)_km$/.exec(k);
  if (m && FACILITY[m[1]]) return t('Number of {facilities} within {n} km', { facilities: t(FACILITY[m[1]][1]), n: m[2] });
  m = /^dichtstbijzijnde_(.+?)_(?:afstand_in_km|afst_in_km)$/.exec(k);
  if (m && FACILITY[m[1]]) return t('Distance to the nearest {facility} (km)', { facility: t(FACILITY[m[1]][0]) });
  return '';
}