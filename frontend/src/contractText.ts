// The C or P of an option in a text, apart so it can be colored: the one after
// a strike (`TSLA 06 Nov 26 400 C`, `101 P · Δ 0.40`)

export type TextPiece = { text: string; right: 'call' | 'put' | null }

const RIGHT = /(?<=\d )([CP])(?=$|[\s?:;,.)·])/

export function splitContracts(text: string): TextPiece[] {
  // A split by a capturing group leaves the letters at the odd places
  return text
    .split(new RegExp(RIGHT, 'g'))
    .map((piece, index): TextPiece => ({ text: piece, right: index % 2 === 0 ? null : piece === 'C' ? 'call' : 'put' }))
    .filter((piece) => piece.text !== '')
}
