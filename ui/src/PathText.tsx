import { Fragment } from 'react';

const parts = /(?<=[\\/])/;

export function PathText({ text }: { text: string }) {
  return text.split(parts).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}
