import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'gam-hero',
  imports: [RouterLink],
  templateUrl: './hero.html',
  styleUrl: './hero.scss',
})
export class HeroComponent {}
