import type { BuildingKind, CampaignCountry, Team } from '../simulation/types';
import { deriveRng } from '../simulation/rng';
import type { BattlefieldSizeId } from './map-sizes';

export type LocalLanguage = 'french' | 'dutch' | 'italian' | 'german' | 'luxembourgish' | 'arabic' | 'northAfricanFrench' | 'northAfricanItalian';
export interface CampaignSector {
  label: string;
  /** Existing landscape families: bocage, orchard, hamlet, forest, fields, town. */
  setting: 0 | 1 | 2 | 3 | 4 | 5;
  language: LocalLanguage;
  /** Battlefield footprint for this sector. */
  size: BattlefieldSizeId;
}
export interface CountryCampaign {
  name: string;
  description: string;
  sectors: readonly CampaignSector[];
  riverChance: number;
  groundTint: number;
  roof: readonly [number, number];
  trees: readonly ('oak' | 'beech' | 'birch' | 'pine' | 'palm' | 'fruitTree' | 'cypress' | 'olive' | 'acacia')[];
  chatter: Record<Team, readonly string[]>;
}

export const CAMPAIGN_COUNTRIES: readonly CampaignCountry[] = ['france', 'belgium', 'italy', 'germany', 'luxembourg', 'netherlands', 'morocco', 'algeria', 'tunisia', 'libya', 'egypt'];
export const NORTH_AFRICAN_COUNTRIES: readonly CampaignCountry[] = ['morocco', 'algeria', 'tunisia', 'libya', 'egypt'];
export function isNorthAfricanCountry(country?: CampaignCountry): boolean {
  return country !== undefined && NORTH_AFRICAN_COUNTRIES.includes(country);
}
export const CAMPAIGNS: Record<CampaignCountry, CountryCampaign> = {
  france: {
    name: 'France', description: 'Normandy hedgerows, orchards, stone villages, and woodland. French signs and building names.',
    sectors: [
      { label: 'Normandie · Bocage', setting: 0, language: 'french', size: 'medium' },
      { label: 'Val de Loire · Vergers', setting: 1, language: 'french', size: 'medium' },
      { label: 'Picardie · Hameau', setting: 2, language: 'french', size: 'small' },
      { label: 'Vosges · Forêt', setting: 3, language: 'french', size: 'small' },
      { label: 'Champagne · Champs', setting: 4, language: 'french', size: 'large' },
      { label: 'Lorraine · Village', setting: 5, language: 'french', size: 'medium' },
    ], riverChance: 0.55, groundTint: 0xb5ba92, roof: [0x897365, 0x5c5047], trees: ['oak', 'beech', 'birch'],
    chatter: { friendly: ['The sign says Rue de l’Église. Keep that church road covered.', 'These Normandy hedges hide a whole squad. Watch the gaps.'], enemy: ['Französisches Dorf voraus. Die Hecken im Auge behalten.', 'An der Kirche sammeln. Straße freihalten.'] },
  },
  belgium: {
    name: 'Belgium', description: 'Flemish farmland and brick villages meet the wooded Ardennes. Dutch and French signs vary by sector.',
    sectors: [
      { label: 'Vlaanderen · Akkers', setting: 4, language: 'dutch', size: 'large' },
      { label: 'Ardennes · Forêt', setting: 3, language: 'french', size: 'small' },
      { label: 'Wallonie · Village', setting: 5, language: 'french', size: 'medium' },
      { label: 'Kempen · Bosweg', setting: 3, language: 'dutch', size: 'medium' },
      { label: 'Brabant · Boomgaarden', setting: 1, language: 'dutch', size: 'medium' },
      { label: 'Meuse · Hameau', setting: 2, language: 'french', size: 'small' },
    ], riverChance: 0.65, groundTint: 0xa9b69a, roof: [0x9b5d45, 0x6b4032], trees: ['oak', 'beech', 'pine'],
    chatter: { friendly: ['Belgian village ahead. Watch the windows along that brick row.', 'The Ardennes roads turn on themselves. Keep the squad together.'], enemy: ['Belgisches Dorf voraus. Fenster beobachten.', 'Im Ardennenwald nicht den Anschluss verlieren.'] },
  },
  italy: {
    name: 'Italy', description: 'Olive groves, stone hamlets, Apennine woodland, and Po Valley farms. Italian signs and terracotta roofs.',
    sectors: [
      { label: 'Toscana · Oliveti', setting: 1, language: 'italian', size: 'small' },
      { label: 'Appennini · Bosco', setting: 3, language: 'italian', size: 'small' },
      { label: 'Valle del Po · Campi', setting: 4, language: 'italian', size: 'large' },
      { label: 'Umbria · Borgo', setting: 5, language: 'italian', size: 'medium' },
      { label: 'Emilia · Frutteti', setting: 1, language: 'italian', size: 'medium' },
      { label: 'Lazio · Case di pietra', setting: 2, language: 'italian', size: 'small' },
    ], riverChance: 0.4, groundTint: 0xc8b785, roof: [0xb3764d, 0x7a492f], trees: ['pine', 'oak', 'pine'],
    chatter: { friendly: ['Via Roma on the sign. Keep an eye on that stone house.', 'Those olive trees hide movement. Check between the rows.'], enemy: ['Italienisches Dorf voraus. Die Steinhäuser decken den Weg.', 'Zwischen den Olivenbäumen tief bleiben.'] },
  },
  germany: {
    name: 'Germany', description: 'Rhineland towns, Eifel farms, and dense mixed forests. German street signs and slate or tile roofs.',
    sectors: [
      { label: 'Hürtgen · Waldweg', setting: 3, language: 'german', size: 'small' },
      { label: 'Rheinland · Felder', setting: 4, language: 'german', size: 'large' },
      { label: 'Rheinland · Ortsmitte', setting: 5, language: 'german', size: 'medium' },
      { label: 'Eifel · Bauernhöfe', setting: 1, language: 'german', size: 'medium' },
      { label: 'Westfalen · Dorf', setting: 5, language: 'german', size: 'medium' },
      { label: 'Eifel · Mischwald', setting: 3, language: 'german', size: 'small' },
    ], riverChance: 0.6, groundTint: 0xa8ad90, roof: [0x777b7a, 0x484c4b], trees: ['pine', 'beech', 'pine', 'oak'],
    chatter: { friendly: ['Kirchstraße. Church street. Cover the junction by the steeple.', 'German woodland is thick here. Keep your buddy in sight.'], enemy: ['Kirchstraße sichern. Die Kreuzung muss frei bleiben.', 'Im Wald bleiben. Nicht auf der offenen Straße sammeln.'] },
  },
  luxembourg: {
    name: 'Luxembourg', description: 'Oesling woodland, Sûre crossings, and Gutland farms. Luxembourgish, French, and German local names.',
    sectors: [
      { label: 'Éislek · Bëschwee', setting: 3, language: 'luxembourgish', size: 'small' },
      { label: 'Sûre · Village', setting: 2, language: 'french', size: 'medium' },
      { label: 'Guttland · Bauerenhäff', setting: 1, language: 'luxembourgish', size: 'medium' },
      { label: 'Mosel · Obstgärten', setting: 1, language: 'german', size: 'small' },
      { label: 'Luxembourg · Carrefour', setting: 5, language: 'french', size: 'large' },
      { label: 'Éislek · Bësch', setting: 3, language: 'luxembourgish', size: 'small' },
    ], riverChance: 0.75, groundTint: 0xa8b394, roof: [0x747977, 0x454b48], trees: ['beech', 'oak', 'pine'],
    chatter: { friendly: ['Luxembourg crossing ahead. Keep that bridge in sight.', 'These wooded lanes are tight. Give the next man some room.'], enemy: ['Brücke in Luxemburg voraus. Den Übergang sichern.', 'Die Waldwege sind eng. Abstand halten.'] },
  },
  netherlands: {
    name: 'The Netherlands', description: 'Polder fields, orchards, brick towns, and broad calm waterways. Dutch signs and building names.',
    sectors: [
      { label: 'Brabant · Poldervelden', setting: 4, language: 'dutch', size: 'large' },
      { label: 'Betuwe · Boomgaarden', setting: 1, language: 'dutch', size: 'medium' },
      { label: 'Gelderland · Rivierdorp', setting: 2, language: 'dutch', size: 'medium' },
      { label: 'Brabant · Dorpsplein', setting: 5, language: 'dutch', size: 'medium' },
      { label: 'Veluwe · Bosweg', setting: 3, language: 'dutch', size: 'small' },
      { label: 'Gelderland · Weilanden', setting: 4, language: 'dutch', size: 'large' },
    ], riverChance: 0.9, groundTint: 0xb0bd98, roof: [0x9a674f, 0x603e31], trees: ['oak', 'birch', 'beech'],
    chatter: { friendly: ['Kerkstraat on the sign. Watch that Dutch church street.', 'Another water crossing. Keep the bridge clear for the squad.'], enemy: ['Holländisches Dorf voraus. Die Brücke freihalten.', 'Die Felder sind offen. Hinter dem Deich bleiben.'] },
  },
  morocco: {
    name: 'Morocco', description: 'Atlantic ports, Marrakech medinas, Atlas foothills, palm oases, and dry stone-walled farms. Arabic and French local names.',
    sectors: [
      { label: 'Casablanca · Port et médina', setting: 5, language: 'northAfricanFrench', size: 'medium' },
      { label: 'Marrakech · Palmeraie', setting: 1, language: 'arabic', size: 'large' },
      { label: 'Moyen Atlas · Vallée', setting: 3, language: 'arabic', size: 'small' },
      { label: 'Fès · Campagne', setting: 2, language: 'northAfricanFrench', size: 'small' },
      { label: 'Chaouia · Plaines', setting: 4, language: 'arabic', size: 'large' },
      { label: 'Tanger · Collines', setting: 0, language: 'northAfricanFrench', size: 'medium' },
    ], riverChance: 0.28, groundTint: 0xc0aa7b, roof: [0xb07a52, 0x7b5438], trees: ['palm', 'olive', 'acacia', 'pine', 'palm'],
    chatter: { friendly: ['The medina gate is ahead. Keep the Kasbah road covered.', 'Palms and dry walls break the sightline. Watch the gaps.'], enemy: ['Marokkanische Medina voraus. Die Gasse im Auge behalten.', 'Hinter den Palmen Deckung nehmen.'] },
  },
  algeria: {
    name: 'Algeria', description: 'Algiers whitewashed hillsides, Kabylie ridges, Oran vineyards, and the dry Hauts Plateaux. Arabic and French local names.',
    sectors: [
      { label: 'Alger · Hauteurs blanches', setting: 5, language: 'northAfricanFrench', size: 'medium' },
      { label: 'Kabylie · Crêtes', setting: 3, language: 'arabic', size: 'small' },
      { label: 'Oran · Vignobles', setting: 1, language: 'northAfricanFrench', size: 'medium' },
      { label: 'Aurès · Djebel', setting: 2, language: 'arabic', size: 'small' },
      { label: 'Hauts Plateaux · Steppe', setting: 4, language: 'arabic', size: 'large' },
      { label: 'Constantine · Vallée', setting: 0, language: 'northAfricanFrench', size: 'large' },
    ], riverChance: 0.3, groundTint: 0xbfae82, roof: [0xa9704a, 0x6f4b34], trees: ['olive', 'cypress', 'pine', 'palm', 'olive'],
    chatter: { friendly: ['White walls on the ridge. Keep the road through the village clear.', 'The plateau is open and dusty. Watch the dry wadi beds.'], enemy: ['Algerisches Dorf voraus. Die Straße kontrollieren.', 'Auf dem Plateau gibt es wenig Deckung.'] },
  },
  tunisia: {
    name: 'Tunisia', description: 'Medjerda farms, Cap Bon orchards, Kasserine ridges, Sfax olive groves, and Tunis medinas. Arabic and French local names.',
    sectors: [
      { label: 'Tunis · Médina', setting: 5, language: 'northAfricanFrench', size: 'medium' },
      { label: 'Kasserine · Djebel', setting: 2, language: 'arabic', size: 'small' },
      { label: 'Sfax · Oliveraies', setting: 1, language: 'arabic', size: 'large' },
      { label: 'Cap Bon · Vergers', setting: 1, language: 'northAfricanFrench', size: 'medium' },
      { label: 'Medjerda · Plaines', setting: 4, language: 'arabic', size: 'large' },
      { label: 'Bizerte · Collines', setting: 3, language: 'arabic', size: 'small' },
    ], riverChance: 0.34, groundTint: 0xb8a06d, roof: [0xb47c4f, 0x795036], trees: ['olive', 'cypress', 'palm', 'olive', 'pine'],
    chatter: { friendly: ['Tunis medina ahead. The minaret is the best landmark.', 'Olive groves and stone walls. Keep the squad off the skyline.'], enemy: ['Tunesische Medina voraus. Die Gassen sichern.', 'Zwischen den Olivenbäumen bleibt die Sicht kurz.'] },
  },
  libya: {
    name: 'Libya', description: 'Tripolitanian medinas, Cyrenaican uplands, Benghazi lanes, Tobruk desert, and Fezzan oases. Arabic and Italian local names.',
    sectors: [
      { label: 'Tripoli · Medina', setting: 5, language: 'northAfricanItalian', size: 'medium' },
      { label: 'Tobruk · Deserto', setting: 0, language: 'arabic', size: 'small' },
      { label: 'Cirenaica · Alture', setting: 3, language: 'northAfricanItalian', size: 'large' },
      { label: 'Bengasi · Dintorni', setting: 2, language: 'northAfricanItalian', size: 'medium' },
      { label: 'Sirte · Sabbia', setting: 4, language: 'arabic', size: 'large' },
      { label: 'Fezzan · Oasi', setting: 1, language: 'arabic', size: 'small' },
    ], riverChance: 0.08, groundTint: 0xc7ab73, roof: [0xb4895d, 0x7c5c40], trees: ['palm', 'acacia', 'olive', 'palm'],
    chatter: { friendly: ['The desert track runs past the kasbah. Watch the open ground.', 'Palm shade and low walls. Keep water and the crossroads covered.'], enemy: ['Libysche Wüste voraus. Weite Sicht, wenig Deckung.', 'In der Oase bleiben. Die Palmen verdecken viel.'] },
  },
  egypt: {
    name: 'Egypt', description: 'Nile Delta canals, Western Desert tracks, El Alamein positions, Suez approaches, and Cairo quarters. Arabic local names.',
    sectors: [
      { label: 'Cairo · Quartiers', setting: 5, language: 'arabic', size: 'large' },
      { label: 'El Alamein · Désert', setting: 0, language: 'arabic', size: 'small' },
      { label: 'Alexandrie · Faubourgs', setting: 2, language: 'arabic', size: 'medium' },
      { label: 'Delta du Nil · Canaux', setting: 4, language: 'arabic', size: 'large' },
      { label: 'Suez · Approches', setting: 3, language: 'arabic', size: 'small' },
      { label: 'Désert Occidental · Pistes', setting: 1, language: 'arabic', size: 'medium' },
    ], riverChance: 0.35, groundTint: 0xc4aa71, roof: [0xb17d54, 0x765238], trees: ['palm', 'acacia', 'olive', 'palm'],
    chatter: { friendly: ['Cairo rooftops ahead. Keep the lane beside the mosque clear.', 'Open desert to the west. Watch the ridge and the palm line.'], enemy: ['Ägyptische Stadt voraus. Die Straßen kreuzen sich.', 'Im Delta die Kanäle im Auge behalten.'] },
  },
};

export function isCampaignCountry(value: unknown): value is CampaignCountry {
  return typeof value === 'string' && CAMPAIGN_COUNTRIES.includes(value as CampaignCountry);
}
export function campaignSectorForSeed(country: CampaignCountry, seed: number): CampaignSector {
  const sectors = CAMPAIGNS[country].sectors;
  return sectors[deriveRng(seed, 0x43414d50).s % sectors.length]!;
}

export const LOCAL_BUILDING_NAMES: Record<LocalLanguage, Record<BuildingKind, readonly string[]>> = {
  french: {
    church: ['Église Saint-Michel', 'Église Notre-Dame'], hospital: ['Hôpital Saint-Jean', 'Hôtel-Dieu'],
    castle: ['Château de la Motte', 'Château du Vieux Pont', 'Forteresse des Prés'],
    house: ['Maison Lambert', 'Maison Dupont', 'Maison Lefèvre'], school: ['École communale', 'École du village'],
    restaurant: ['Auberge du Pont', 'Restaurant de la Gare'], bakery: ['Boulangerie Marchand', 'Le Fournil'],
    clinic: ['Cabinet médical', 'Clinique Saint-Jean'], generalStore: ['Épicerie Dupont', 'Magasin général'],
    bar: ['Café du Marché', 'Le Bistrot'], barn: ['Grange du Moulin', 'Grange des Prés'],
    windmill: ['Moulin du Vent', 'Moulin de la Plaine'], caravanserai: ['Caravansérail du Pont', 'Fondouk du Marché'],
    pigeonTower: ['Colombier du Château', 'Pigeonnier du Village'],
  },
  dutch: {
    church: ['Sint-Martinuskerk', 'Dorpskerk'], hospital: ['Sint-Jozefziekenhuis', 'Gasthuis'],
    castle: ['Kasteel De Motte', 'Kasteel aan de Maas', 'Oud Kasteel'],
    house: ['Huis De Vries', 'Huis Janssen', 'Huis Van Dijk'], school: ['Dorpsschool', 'Sint-Jozefschool'],
    restaurant: ['Herberg De Brug', 'Restaurant Het Station'], bakery: ['Bakkerij Janssen', 'Dorpsbakkerij'],
    clinic: ['Dokterspraktijk', 'Dorpskliniek'], generalStore: ['Kruidenierswinkel', 'De Dorpswinkel'],
    bar: ['Café De Markt', 'Herberg De Molen'], barn: ['Schuur De Molen', 'Boerenschuur'],
    windmill: ['Molen De Vries', 'Poldermolen'], caravanserai: ['Karavanserai aan de Weg', 'Reizigersherberg'],
    pigeonTower: ['Duiventoren', 'Duifhuis'],
  },
  italian: {
    church: ['Chiesa di San Michele', 'Chiesa di Santa Maria'], hospital: ['Ospedale San Giovanni', 'Ospedale del paese'],
    castle: ['Castello della Rocca', 'Castello sul Ponte', 'Rocca Vecchia'],
    house: ['Casa Rossi', 'Casa Bianchi', 'Casa Moretti'], school: ['Scuola comunale', 'Scuola del paese'],
    restaurant: ['Trattoria del Ponte', 'Osteria della Piazza'], bakery: ['Panificio Rossi', 'Forno del paese'],
    clinic: ['Ambulatorio medico', 'Clinica San Marco'], generalStore: ['Alimentari Bianchi', 'Emporio del paese'],
    bar: ['Bar della Piazza', 'Caffè Roma'], barn: ['Fienile Rossi', 'Granaio del Mulino'],
    windmill: ['Mulino a vento', 'Mulino della Piana'], caravanserai: ['Caravanserraglio del Porto', 'Fondaco dei Mercanti'],
    pigeonTower: ['Torre dei Piccioni', 'Colombaia'],
  },
  german: {
    church: ['Sankt-Michaels-Kirche', 'Dorfkirche'], hospital: ['Sankt-Johannes-Krankenhaus', 'Städtisches Krankenhaus'],
    castle: ['Burg am Fluss', 'Schloss Falkenstein', 'Alte Festung'],
    house: ['Haus Müller', 'Haus Schmidt', 'Haus Weber'], school: ['Dorfschule', 'Volksschule'],
    restaurant: ['Gasthaus zur Brücke', 'Gasthof am Markt'], bakery: ['Bäckerei Müller', 'Dorfbäckerei'],
    clinic: ['Arztpraxis', 'Landarztpraxis'], generalStore: ['Kolonialwaren Schmidt', 'Dorfladen'],
    bar: ['Zur alten Mühle', 'Schankstube am Markt'], barn: ['Scheune Weber', 'Scheune am Hof'],
    windmill: ['Windmühle am Deich', 'Alte Windmühle'], caravanserai: ['Karawanserei am Tor', 'Fremdenhaus'],
    pigeonTower: ['Taubenturm', 'Taubenhaus'],
  },
  luxembourgish: {
    church: ['Duerfkierch', 'Michaelskierch'], hospital: ['Spidol', 'Saint-Jean Spidol'],
    castle: ['Buerg op der Héicht', 'Schlass um Floss', 'Al Buerg'],
    house: ['Haus Schmit', 'Haus Weber', 'Haus Muller'], school: ['Duerfschoul', 'Gemengeschoul'],
    restaurant: ['Auberge du Pont', 'Restaurant de la Place'], bakery: ['Bäckerei Schmit', 'Duerfbäckerei'],
    clinic: ['Dokterpraxis', 'Clinique du village'], generalStore: ['Duerfbuttek', 'Épicerie Schmit'],
    bar: ['Café de la Place', 'Café beim Millen'], barn: ['Scheier', 'Scheier beim Haff'],
    windmill: ['Wandmillen', 'Al Millen'], caravanserai: ['Karawanserei', 'Reebesch-Station'],
    pigeonTower: ['Dauwetürm', 'Dauwehaus'],
  },
  arabic: {
    church: ['مسجد سيدي بوقرين', 'المسجد الكبير'], hospital: ['المستشفى المدني', 'مستشفى سيدي سليمان'],
    castle: ['قصبة المدينة', 'برج الساحل', 'قلعة الواحة'],
    house: ['دار المدينة', 'دار سيدي علي', 'بيت النخيل'], school: ['مدرسة المدينة', 'مدرسة الكتّاب'],
    restaurant: ['مقهى الساحة', 'مطعم الميناء'], bakery: ['فرن الحي', 'مخبز المدينة'],
    clinic: ['المستوصف', 'عيادة الحي'], generalStore: ['سوق المدينة', 'دكان الحي'],
    bar: ['مقهى المدينة', 'مقهى الواحة'], barn: ['مخزن القصبة', 'مزرعة الواحة'],
    windmill: ['طاحونة الهواء', 'طاحونة الواحة'], caravanserai: ['خان القوافل', 'فندق المدينة'],
    pigeonTower: ['برج الحمام', 'برج الطيور'],
  },
  northAfricanFrench: {
    church: ['Mosquée Sidi Bou Saïd', 'Grande Mosquée de la Kasbah'], hospital: ['Hôpital Saint-Louis', 'Hôpital civil'],
    castle: ['Kasbah des Oudayas', 'Bordj El Kébir', 'Kasbah de la Médina'],
    house: ['Dar El Bahia', 'Dar Sidi Yahia', 'Maison de la Médina'], school: ['École de la Kasbah', 'Madrasa El Attarine'],
    restaurant: ['Café Maure', 'Restaurant de la Place'], bakery: ['Boulangerie du Souk', 'Four de la Médina'],
    clinic: ['Dispensaire central', 'Cabinet médical'], generalStore: ['Souk El Attarine', 'Épicerie de la Médina'],
    bar: ['Café de la Kasbah', 'Café des Voyageurs'], barn: ['Dépôt du Fondouk', 'Ferme des Oasis'],
    windmill: ['Moulin à vent', 'Moulin de la Palmeraie'], caravanserai: ['Caravansérail de la Kasbah', 'Fondouk des Voyageurs'],
    pigeonTower: ['Pigeonnier de la Kasbah', 'Tour aux Pigeons'],
  },
  northAfricanItalian: {
    church: ['Moschea di Tripoli', 'Moschea della Medina'], hospital: ['Ospedale di Bengasi', 'Ospedale civile'],
    castle: ['Kasbah di Tripoli', 'Forti di Tobruch', 'Kasbah della Città Vecchia'],
    house: ['Casa della Medina', 'Casa del Souk', 'Villa di Bengasi'], school: ['Scuola della Medina', 'Scuola di Tobruch'],
    restaurant: ['Caffè della Piazza', 'Trattoria del Porto'], bakery: ['Panificio del Souk', 'Forno della Medina'],
    clinic: ['Ambulatorio della Medina', 'Dispensario del Port'], generalStore: ['Souk dei Mercanti', 'Emporio della Città'],
    bar: ['Caffè del Porto', 'Caffè della Medina'], barn: ['Magazzino del Fondaco', 'Fattoria del Deserto'],
    windmill: ['Mulino a vento', 'Mulino del Deserto'], caravanserai: ['Caravanserraglio della Medina', 'Fondaco del Porto'],
    pigeonTower: ['Torre dei Piccioni', 'Colombaia della Medina'],
  },
};
export const LOCAL_STREET_SIGNS: Record<LocalLanguage, readonly string[]> = {
  french: ['Rue de l’Église', 'Place du Marché'], dutch: ['Kerkstraat', 'Dorpsstraat'],
  italian: ['Via Roma', 'Piazza della Chiesa'], german: ['Kirchstraße', 'Marktplatz'],
  luxembourgish: ['Duerfstrooss', 'Kierchewee'],
  arabic: ['شارع المدينة', 'سوق المدينة'], northAfricanFrench: ['Rue de la Kasbah', 'Avenue du Souk'],
  northAfricanItalian: ['Via della Medina', 'Corso del Porto'],
};
