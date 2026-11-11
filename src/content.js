/**
 * Reads the worries straight from content/worries.md, so the writing lives in one
 * human-friendly file. Each "### N. Title (where it is)" section becomes one hotspot,
 * in order: 1 envelope, 2 phone, 3 sketchbook, 4 shirt, 5 tea, 6 pigeons, 7 view.
 */
const ORDER = ['envelope', 'phone', 'sketchbook', 'shirt', 'tea', 'pigeons', 'view']

// What each thing is called on the roof, in Arabic (shown on its story card)
// How each Arabic name is said, and the Egyptian words in the stories (the glossary, WCAG 3.1.3)
const SAID = {
  envelope: 'el-zarf, the envelope',
  phone: 'el-mobile, the mobile phone',
  sketchbook: 'korrasset el-rasm, the sketchbook',
  shirt: 'el-amees, the shirt',
  tea: 'el-shai, the tea',
  pigeons: 'borg el-hamam, the pigeon tower',
  view: 'el-manzar, the view',
}
export const GLOSSARY = {
  Khalto: 'aunt (your mother’s sister)',
  Gedo: 'grandpa',
  shai: 'tea: black, strong and sweet, in a small glass',
}

const ARABIC = {
  envelope: 'الظرف',
  phone: 'الموبايل',
  sketchbook: 'كراسة الرسم',
  shirt: 'القميص',
  tea: 'الشاي',
  pigeons: 'برج الحمام',
  view: 'المنظر',
}

export async function loadWorries(url = 'content/worries.md') {
  const md = await fetch(url).then((r) => {
    if (!r.ok) throw new Error(`Couldn't load ${url} (${r.status})`)
    return r.text()
  })

  const worries = {}
  // Only the worries: from the first "###" up to the next "##" section (unlock, closing lines...)
  const start = md.indexOf('\n### ')
  const end = start < 0 ? -1 : md.indexOf('\n## ', start)
  const worriesPart = start < 0 ? '' : md.slice(start, end < 0 ? undefined : end)
  const sections = worriesPart.split(/\n### /).slice(1)
  sections.forEach((section) => {
    const lines = section.split('\n')
    const heading = lines[0].match(/^(\d+)\.\s*(.+?)(?:\s*\((.+)\))?\s*$/)
    if (!heading) return
    const index = Number(heading[1]) - 1
    const id = ORDER[index]
    if (!id) return
    const body = lines.slice(1)
    const caption = body.find((l) => /^\*[^*].*\*$/.test(l.trim()))?.trim().slice(1, -1) ?? ''
    const quote = body
      .filter((l) => l.startsWith('>'))
      .map((l) => l.replace(/^>\s?/, ''))
      .join(' ')
      .trim()
    worries[id] = { id, index, title: heading[2].trim(), arabic: ARABIC[id], said: SAID[id], where: heading[3] ?? '', caption, quote }
  })

  const unlock = md.match(/## Unlock moment[\s\S]*?\n>\s*\*?(.+?)\*?\s*\n/)?.[1]?.trim() ?? 'Look up.'
  return { worries, order: ORDER, unlockLine: unlock }
}
