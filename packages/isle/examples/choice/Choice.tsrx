import { track } from 'isle';
import { parse } from './parse.ts';

export function Choice({ input }: { input: string }) @{
  let mode = track('a');
  let text = track(input);

  <section>
    <button type="button" onClick={() => mode.value = mode.value === 'a' ? 'b' : mode.value === 'b' ? 'c' : 'a'}>next</button>
    <button type="button" onClick={() => text.value = text.value === '1' ? 'x' : '1'}>toggle</button>
    @switch (mode.value) {
      @default: { <p>other</p> }
      @case 'a': { <p>first</p> }
      @case 'b': { <p>second</p> }
    }
    @try {
      <output>{parse(text.value)}</output>
    } @catch (error) {
      <output class="error">{error instanceof Error ? error.message : 'failed'}</output>
    }
  </section>
}
