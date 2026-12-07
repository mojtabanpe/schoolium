import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

/** Landing page for people who have the meeting id but not the full link. */
@Component({
  selector: 'gam-room-home',
  imports: [FormsModule, RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly router = inject(Router);

  protected slug = '';
  protected readonly error = signal<string | null>(null);

  protected go() {
    const slug = this.slug.trim();
    if (!/^[a-zA-Z0-9-]+$/.test(slug)) {
      this.error.set('شناسهٔ جلسه فقط حرف انگلیسی، رقم و خط تیره دارد.');
      return;
    }
    this.router.navigate(['/m', slug]);
  }
}
