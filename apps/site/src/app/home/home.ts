import { Component, afterNextRender, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { NavbarComponent } from '../components/navbar/navbar';
import { SliderComponent } from '../components/slider/slider';
import { HeroComponent } from '../components/hero/hero';
import { StatsComponent } from '../components/stats/stats';
import { ShowreelComponent } from '../components/showreel/showreel';
import { LevelsComponent } from '../components/levels/levels';
import { FacilitiesComponent } from '../components/facilities/facilities';
import { WhyComponent } from '../components/why/why';
import { StaffComponent } from '../components/staff/staff';
import { TimelineComponent } from '../components/timeline/timeline';
import { NewsComponent } from '../components/news/news';
import { HonorsComponent } from '../components/honors/honors';
import { ArticlesComponent } from '../components/articles/articles';
import { ContactComponent } from '../components/contact/contact';
import { FooterComponent } from '../components/footer/footer';

@Component({
  selector: 'gam-home',
  templateUrl: './home.html',
  imports: [
    NavbarComponent,
    SliderComponent,
    HeroComponent,
    StatsComponent,
    ShowreelComponent,
    LevelsComponent,
    FacilitiesComponent,
    WhyComponent,
    StaffComponent,
    TimelineComponent,
    NewsComponent,
    HonorsComponent,
    ArticlesComponent,
    ContactComponent,
    FooterComponent,
  ],
})
export class HomeComponent {
  constructor() {
    const route = inject(ActivatedRoute);
    const doc = inject(DOCUMENT);
    afterNextRender(() => {
      const fragment = route.snapshot.fragment;
      if (fragment) {
        // wait a tick so sections are rendered before scrolling
        setTimeout(() => {
          doc.getElementById(fragment)?.scrollIntoView({ behavior: 'smooth' });
        }, 150);
      }
    });
  }
}
