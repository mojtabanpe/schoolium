import { Component, input, output } from '@angular/core';
import { HlmButton } from '@schoolium/button';

export interface DetailRow {
  label: string;
  value: string;
}

export interface DetailSection {
  title: string;
  rows: DetailRow[];
}

/**
 * Read-only modal for a public form submission. Both application forms feed it the
 * same shape, so the answer layout lives in one place.
 */
@Component({
  selector: 'gam-submission-detail',
  imports: [HlmButton],
  templateUrl: './submission-detail.html',
})
export class SubmissionDetail {
  heading = input.required<string>();
  sections = input.required<DetailSection[]>();
  closed = output<void>();
}
