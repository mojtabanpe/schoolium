import { Component, afterNextRender, inject } from '@angular/core';
import { SeoService } from '../core/seo.service';
import { SiteProfileService } from '../core/site-profile.service';
import { DOCUMENT } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NavbarComponent } from '../components/navbar/navbar';
import { SliderComponent } from '../components/slider/slider';
import { HeroComponent } from '../components/hero/hero';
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
    RouterLink,
    NavbarComponent,
    HeroComponent,
    SliderComponent,
    NewsComponent,
    TimelineComponent,
    LevelsComponent,
    FacilitiesComponent,
    WhyComponent,
    HonorsComponent,
    StaffComponent,
    ArticlesComponent,
    ShowreelComponent,
    ContactComponent,
    FooterComponent,
  ],
})
export class HomeComponent {
  readonly profile = inject(SiteProfileService);
  private readonly seo = inject(SeoService);

  constructor() {
    const route = inject(ActivatedRoute);
    const doc = inject(DOCUMENT);

    afterNextRender(() => {
      if (!this.profile.isDemoProfile) {
        this.seo.setPage();
      }
      const fragment = route.snapshot.fragment;
      if (fragment) {
        setTimeout(() => {
          doc.getElementById(fragment)?.scrollIntoView({ behavior: 'smooth' });
        }, 150);
      }
    });
  }
}
