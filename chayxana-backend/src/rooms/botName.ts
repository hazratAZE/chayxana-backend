const MALE_NAMES: readonly string[] = [
  "Murad", "Elvin", "Kamran", "Rəşad", "Tural", "Orxan", "Nicat", "Elçin",
  "Vüsal", "Ramin", "Anar", "Cavid", "Fərid", "Emin", "İlqar", "Samir",
  "Rövşən", "Zaur", "Namiq", "Eldar", "Pərviz", "Azər", "Ruslan", "Toğrul",
  "Ayxan", "Kənan", "Ceyhun", "Natiq", "Vaqif", "Rauf", "Emil", "Mahir",
  "Kerem", "Emre", "Burak", "Mert", "Serkan", "Hakan", "Deniz", "Can",
  "Timur", "Artur", "Maksim", "Denis", "Marat", "Daniel", "Leo", "Adam",
];

const FEMALE_NAMES: readonly string[] = [
  "Aysel", "Leyla", "Nigar", "Günel", "Sevinc", "Aynur", "Lalə", "Könül",
  "Nərmin", "Fidan", "Aytən", "Gülnar", "Səbinə", "Nuray", "Zəhra", "Xəyalə",
  "Arzu", "Ülviyyə", "Ramilə", "Turanə", "Mədinə", "Fatimə", "Jalə", "Vəfa",
  "Aygün", "Elnarə", "Şəbnəm", "Pərvanə", "Kəmalə", "Afaq", "Zeynəb", "Sara",
  "Elif", "Zeynep", "Merve", "Defne", "Selin", "Derya", "Melis", "Ece",
  "Alina", "Karina", "Darya", "Milana", "Kamila", "Emma", "Sofia", "Mia",
];

/** Qadın emojiləri: 👩, 🧕 və ya qadın işarəsi (♀). */
const FEMALE_AVATAR = /👩|🧕|♀/u;
/** İnsan olmayan avatarlara hər iki siyahıdan ad düşə bilər. */
const ANIMAL_AVATAR = /🐱|🐶|🦊|🐺|🐻/u;

const firstWord = (name: string) =>
  name.trim().split(/\s+/)[0].toLocaleLowerCase("az");

/** Avatara uyğun ad seçir; otaqda eyni adlı iki nəfər olmur. */
export function pickBotName(
  avatar: string,
  usedNames: readonly string[],
  random: () => number = Math.random,
): string {
  const names = ANIMAL_AVATAR.test(avatar)
    ? [...MALE_NAMES, ...FEMALE_NAMES]
    : FEMALE_AVATAR.test(avatar) ? FEMALE_NAMES : MALE_NAMES;
  const used = new Set(usedNames.map(firstWord));
  const free = names.filter((name) => !used.has(firstWord(name)));
  return free[Math.floor(random() * free.length)];
}
