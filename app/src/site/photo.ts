import type { ImageSourcePropType } from 'react-native';

/** The web address of a bundled photo, for a plain <img>. */
export function photoUrl(source: ImageSourcePropType): string {
  return typeof source === 'string' ? source : ((source as { uri?: string }).uri ?? '');
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
