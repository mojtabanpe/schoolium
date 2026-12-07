export type FilterOperator = 'eq' | 'neq' | 'in' | 'is' | 'contains';

export interface DataFilter {
  column: string;
  operator: FilterOperator;
  value: unknown;
}

export interface DataOrder {
  column: string;
  ascending?: boolean;
  nullsFirst?: boolean;
}

export interface DataQuery {
  table: string;
  operation?: 'select' | 'insert' | 'update' | 'delete' | 'upsert';
  select?: string;
  values?: Record<string, unknown> | Record<string, unknown>[];
  filters?: DataFilter[];
  orders?: DataOrder[];
  limit?: number;
  single?: boolean;
  maybeSingle?: boolean;
  head?: boolean;
  or?: string[];
}

export interface DataResult {
  data: unknown;
  error: { message: string } | null;
  count?: number;
}
