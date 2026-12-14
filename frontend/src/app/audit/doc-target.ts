/** Where the viewer must go: a new object per click, so clicking the same citation twice still navigates. */
export interface DocTarget {
  page: number;
  quote: string;
}
