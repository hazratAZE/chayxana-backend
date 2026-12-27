/** Oyun müxtəlif ölkələrdə oynanılır: hər bölgədən eyni sayda ad var. */
const MALE_NAMES: readonly string[] = [
  // Azərbaycan
  "Murad", "Elvin", "Kamran", "Rəşad", "Tural", "Orxan", "Nicat", "Vüsal",
  // Türkiyə
  "Kerem", "Emre", "Burak", "Mert", "Serkan", "Hakan", "Onur", "Can",
  // Rusiya
  "Иван", "Дмитрий", "Максим", "Артём", "Sergey", "Alexey", "Nikita", "Roman",
  // İngilis dilli
  "James", "Oliver", "Jack", "Ethan", "Ryan", "Liam", "Noah", "Tyler",
  // Almaniya
  "Lukas", "Jonas", "Felix", "Finn", "Niklas", "Tobias", "Stefan", "Jan",
  // İspaniya və Latın Amerikası
  "Mateo", "Javier", "Diego", "Pablo", "Santiago", "Andrés", "Carlos", "Álvaro",
  // Fransa
  "Hugo", "Louis", "Antoine", "Théo", "Mathis", "Julien", "Bastien", "Rémi",
  // Digər ölkələr
  "Marco", "Luca", "Omar", "Ahmed", "Giorgi", "Arjun", "Mateusz", "João",
];

const FEMALE_NAMES: readonly string[] = [
  // Azərbaycan
  "Aysel", "Leyla", "Nigar", "Günel", "Aynur", "Lalə", "Nərmin", "Fidan",
  // Türkiyə
  "Elif", "Zeynep", "Merve", "Defne", "Selin", "Derya", "Melis", "Ece",
  // Rusiya
  "Анна", "Мария", "Екатерина", "Дарья", "Alina", "Polina", "Olga", "Irina",
  // İngilis dilli
  "Emma", "Olivia", "Grace", "Chloe", "Lily", "Megan", "Hannah", "Zoe",
  // Almaniya
  "Mia", "Lena", "Marie", "Lea", "Johanna", "Katrin", "Greta", "Anke",
  // İspaniya və Latın Amerikası
  "Lucía", "Carmen", "Valentina", "Paula", "Camila", "Martina", "Elena", "Inés",
  // Fransa
  "Camille", "Manon", "Clémence", "Juliette", "Margaux", "Amélie", "Élodie", "Océane",
  // Digər ölkələr
  "Giulia", "Chiara", "Fatima", "Yasmin", "Nino", "Priya", "Zofia", "Beatriz",
];

/** Qadın emojiləri: 👩, 🧕 və ya qadın işarəsi (♀). */
const FEMALE_AVATAR = /👩|🧕|♀/u;
/** İnsan olmayan avatarlara hər iki siyahıdan ad düşə bilər. */
const ANIMAL_AVATAR = /🐱|🐶|🦊|🐺|🐻/u;

/** Hər üç botdan təxminən biri qonaq kimi görünür. */
const GUEST_SHARE = 0.35;
const GUEST_ALPHABET =
  "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Tətbiqin qonaqlara verdiyi adla eyni formada: "Player x7Kq2mBa"
 * (Firebase UID-nin ilk 8 simvolu).
 */
function guestName(random: () => number): string {
  let suffix = "";
  while (suffix.length < 8) {
    suffix += GUEST_ALPHABET[Math.floor(random() * GUEST_ALPHABET.length)];
  }
  return `Player ${suffix}`;
}

const firstWord = (name: string) =>
  name.trim().split(/\s+/)[0].toLocaleLowerCase("az");

/**
 * Ya qonaq adı, ya da avatara uyğun ad seçir; otaqda eyni adlı iki nəfər olmur.
 */
export function pickBotName(
  avatar: string,
  usedNames: readonly string[],
  random: () => number = Math.random,
): string {
  // Təsadüfi sonluq təkrarlanmır: 62^8 variant var.
  if (random() < GUEST_SHARE) return guestName(random);
  const names = ANIMAL_AVATAR.test(avatar)
    ? [...MALE_NAMES, ...FEMALE_NAMES]
    : FEMALE_AVATAR.test(avatar) ? FEMALE_NAMES : MALE_NAMES;
  const used = new Set(usedNames.map(firstWord));
  const free = names.filter((name) => !used.has(firstWord(name)));
  return free[Math.floor(random() * free.length)];
}
