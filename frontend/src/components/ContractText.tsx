import { splitContracts } from '../contractText.ts'

/** A text with the C of a call and the P of a put in their colors. */
export function ContractText({ text }: { text: string }) {
  return (
    <>
      {splitContracts(text).map(({ text: piece, right }, index) =>
        right === null ? (
          piece
        ) : (
          <span key={index} className={`contract-${right}`}>
            {piece}
          </span>
        ),
      )}
    </>
  )
}
