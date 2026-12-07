import { Component, input } from '@angular/core';

@Component({
  selector: 'gam-skeleton-rows',
  templateUrl: './skeleton-rows.html',
})
export class SkeletonRows {
  count = input(6);
  protected items() { return Array(this.count()).fill(0); }
}
