// The series sheet is one A4 landscape page with 8 mm margins, see "@page" in index.css.
const PAGE = { width: 1062, height: 731 } // CSS pixels inside the margins, a hair less than 194 mm so rounding cannot spill
const SMALLEST = 0.6

/** Scale the sheet down until it fits the page. Measured with the printed fonts and widths, on any screen. */
export function fitPaper(sheet: HTMLElement) {
  sheet.classList.add('paper')
  let fit = 1
  for (; fit > SMALLEST; fit -= 0.02) {
    sheet.style.width = `${PAGE.width / fit}px` // a smaller scale also gives the lines more room
    if (sheet.scrollHeight * fit <= PAGE.height) break
  }
  sheet.style.width = ''
  sheet.style.setProperty('--fit', String(fit))
  sheet.classList.remove('paper')
}
