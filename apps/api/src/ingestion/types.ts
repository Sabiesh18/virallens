export interface ParsedBlock {
  type: 'heading' | 'paragraph' | 'table';
  pageNumber: number;
  sectionHeading: string | null;
  text: string;
}

export interface ParsedDocument {
  pageCount: number;
  tableCount: number;
  wordCount: number;
  headings: string[];
  blocks: ParsedBlock[];
}

export interface DocumentChunkInput {
  chunkIndex: number;
  pageNumber: number;
  sectionHeading: string | null;
  isTable: boolean;
  content: string;
}
