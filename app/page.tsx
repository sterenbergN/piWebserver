import Link from 'next/link';
import { getResume } from '@/lib/resume-store';
import { getCadProjects, getGalleryAlbums, getLibraryDocuments, getPosts, type GalleryAlbum } from '@/lib/site-content';
import { mediaSrc, mediaSrcSet } from '@/lib/media-url';
import ContactLinks from '@/components/home/ContactLinks';
import ExperienceCard from '@/components/home/ExperienceCard';
import SkillsCard from '@/components/home/SkillsCard';
import CadSection from '@/components/home/CadSection';
import PiBadge from '@/components/home/PiBadge';
import HomeWidgets from '@/components/home/HomeWidgets';
import { HomeRooms } from '@/components/Rooms';
import { getAuthenticatedWorkoutUserId, isAdminAuthenticated } from '@/lib/security/server-auth';
import { onshapeConfigured } from '@/lib/cad/onshape-export';
import './home.css';

// Rendered on the server from the content files, so the page arrives complete
// (no blank screen while the browser fetches the resume, posts and CAD list).

const CATEGORY_COLORS: Record<string, string> = {
  // Theme-aware tokens defined in home.css so every category passes WCAG AA in Light and Dark mode.
  Automation: 'var(--cat-automation)',
  Infrastructure: 'var(--cat-infrastructure)',
  Software: 'var(--cat-software)',
  Hardware: 'var(--cat-hardware)',
  Other: 'var(--cat-other)',
};

const countPhotos = (albums: GalleryAlbum[]): number => albums.reduce((n, a) => n + a.images.length + countPhotos(a.albums), 0);
const hasAlbum = (albums: GalleryAlbum[], id: string): boolean => albums.some((a) => a.id === id || hasAlbum(a.albums, id));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const formatDate = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const Arrow = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>
);

export default async function Home() {
  const [{ profile, experience, skills, projects }, posts, cadProjects, albums, documents, isAdmin, userId] = await Promise.all([
    getResume(), getPosts(), getCadProjects(), getGalleryAlbums(), getLibraryDocuments(), isAdminAuthenticated(), getAuthenticatedWorkoutUserId(),
  ]);
  const latestPosts = [...posts].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 3);
  const photoCount = countPhotos(albums);
  const signedIn = isAdmin || !!userId;

  // What's really there, in place of a general description.
  const blurbs = {
    ...(photoCount ? { '/gallery': plural(photoCount, 'photo') } : {}),
    ...(posts.length ? { '/blog': plural(posts.length, 'write-up') } : {}),
    // The Library is a shelf in the Reader; that's what a visitor finds there.
    ...(documents.length && !signedIn ? { '/reader': `${plural(documents.length, 'document')} in the Library` } : {}),
  };

  return (
    <div className="home">
      {/* Hero */}
      {signedIn ? (
        /* Signed in you're here for your day, so the introduction is one line and your widgets come first. */
        <section className="home-hello">
          <h1>{profile.name}</h1>
          <PiBadge />
          {isAdmin && <Link href="/admin/resume" className="btn btn-secondary home-hello-edit">✏️ Edit home page</Link>}
        </section>
      ) : (
        <section className="hero-gradient home-hero">
          <PiBadge />
          <h1 className="home-name">{profile.name}</h1>
          <p className="home-headline">{profile.headline}</p>
          {profile.location && <p className="home-location">📍 {profile.location}</p>}
          <div className="home-ctas">
            <a href="#explore" className="btn btn-primary home-cta">🧭 Look around</a>
            <Link href="/party" className="btn btn-secondary home-cta">🎉 Party games</Link>
          </div>
          <ContactLinks links={profile.links} email={profile.email} />
        </section>
      )}

      {/* Your day and workouts, then everything on the site by what you'd come here for. A visitor gets the map first. */}
      {signedIn && <HomeWidgets signedIn={!!userId} />}
      <HomeRooms isAdmin={isAdmin} signedIn={signedIn} blurbs={blurbs} />
      {signedIn ? <ContactLinks links={profile.links} email={profile.email} /> : <HomeWidgets signedIn={!!userId} />}

      {/* Now: what I'm up to lately (edited in the resume editor) */}
      {profile.now?.length > 0 && (
        <section className="premium-card">
          <div className="home-section-head">
            <h2 style={{ fontSize: '1.5rem' }}>Now</h2>
            {profile.updatedAt && <span className="home-muted-sm">Updated {formatDate(profile.updatedAt)}</span>}
          </div>
          <div className="home-now">
            {profile.now.map((item, i) => (
              <div key={i}>
                <div className="home-now-label">{item.label}</div>
                <div>{item.text}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Experience & Skills */}
      {(experience.length > 0 || skills.length > 0) && (
        <section className="home-two-up">
          {experience.length > 0 && <ExperienceCard experience={experience} />}
          {skills.length > 0 && <SkillsCard skills={skills} intro={profile.skillsIntro} />}
        </section>
      )}

      {/* Latest posts */}
      {latestPosts.length > 0 && (
        <section>
          <div className="home-section-head">
            <h2>Latest posts</h2>
            <Link href="/blog" className="home-more">All posts <Arrow /></Link>
          </div>
          <div className="home-posts">
            {latestPosts.map((post, i) => (
              <Link key={post.slug} href={`/blog/${post.slug}`} className="premium-card home-post">
                {post.image && (
                  <img
                    src={mediaSrc(post.image, 640)}
                    srcSet={mediaSrcSet(post.image, [400, 640, 960])}
                    sizes="(max-width: 700px) 100vw, 400px"
                    alt=""
                    loading={i === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                  />
                )}
                <div className="home-post-body">
                  {post.date && <div className="home-muted-sm">{formatDate(post.date)}{post.category ? ` · ${post.category}` : ''}</div>}
                  <h3>{post.title}</h3>
                  {post.description && <p>{post.description}</p>}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Projects (hidden until there is something to feature) */}
      {projects.length > 0 && (
        <section id="projects">
          <div className="home-section-head" style={{ display: 'block', textAlign: 'center' }}>
            <h2>Featured projects</h2>
            <p className="home-muted">Highlights from my blog and portfolio.</p>
          </div>
          <div className="home-projects">
            {projects.map(project => {
              const color = CATEGORY_COLORS[project.category] || CATEGORY_COLORS.Other;
              const albumId = project.albumId && hasAlbum(albums, project.albumId) ? project.albumId : null;
              return (
                <div key={project.id} className="premium-card home-project">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
                    <h3>{project.name}</h3>
                    <span
                      className="home-tag"
                      style={{
                        color,
                        borderColor: `color-mix(in srgb, ${color} 40%, transparent)`,
                        background: `color-mix(in srgb, ${color} 12%, transparent)`,
                      }}
                    >
                      {project.category}
                    </span>
                  </div>
                  <p>{project.description}</p>
                  {(project.post || albumId) && (
                    <div className="home-project-links">
                      {project.post && <Link href={`/blog/${project.post.slug}`}>Read write-up <Arrow /></Link>}
                      {albumId && <Link href={`/gallery?album=${encodeURIComponent(albumId)}`}>Photos <Arrow /></Link>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Signed in as admin, the section shows (even empty) so models can be added here. */}
      {(cadProjects.length > 0 || isAdmin) && <CadSection projects={cadProjects} isAdmin={isAdmin} onshape={isAdmin && onshapeConfigured()} />}

      {/* Philosophy */}
      <section className="home-philosophy">
        <div className="home-philosophy-icon" aria-hidden>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="8" rx="2" ry="2" /><rect x="2" y="14" width="20" height="8" rx="2" ry="2" /><line x1="6" y1="6" x2="6.01" y2="6" /><line x1="6" y1="18" x2="6.01" y2="18" /></svg>
        </div>
        <h2>Self-hosted architecture</h2>
        <p className="home-muted">
          This entire portfolio, gallery, and blog is served by a self-hosted Next.js application running on a low-power Raspberry Pi in my home lab — a small bet on digital independence, privacy, and full-stack engineering.
        </p>
        <Link href="/stats" className="home-more" style={{ justifyContent: 'center', marginTop: '1rem' }}>See the server&apos;s live stats <Arrow /></Link>
      </section>
    </div>
  );
}
