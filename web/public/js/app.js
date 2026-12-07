/**
 * Swarika — Frontend Platform Controller
 * Interactive logic for Navigation, Discord Login, Team Showcase, Command Browser, FAQ, and Dashboard.
 */

window.App = {
    user: null,
    products: {},
    commands: [],
    categories: [],
    activeCategory: 'All',
    searchQuery: '',
    supportServerUrl: 'https://discord.gg/HmF4ysfae4',

    async init() {
        this.initMobileNav();
        this.initFAQ();
        this.initScrollReveal();
        await this.loadAuthUser();
        await this.loadProducts();
        await this.initTeamSection();
        await this.initCommandBrowser();
        await this.initStatusPage();
    },

    initScrollReveal() {
        const targets = document.querySelectorAll('.card, .diva-feature-row, .faq-item, .cta-banner, .team-card, .cmd-card, [data-reveal]');
        if (!('IntersectionObserver' in window)) {
            targets.forEach(el => el.classList.add('is-visible'));
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-visible');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });

        targets.forEach((el, idx) => {
            el.classList.add('reveal-ready');
            el.style.transitionDelay = `${Math.min(idx % 6, 5) * 45}ms`;
            observer.observe(el);
        });
    },

    initMobileNav() {
        const btn = document.getElementById('navHamburger');
        const drawer = document.getElementById('mobileDrawer');
        if (!btn || !drawer) return;

        btn.addEventListener('click', () => {
            drawer.classList.toggle('open');
            btn.innerText = drawer.classList.contains('open') ? '✕' : '☰';
        });

        // Close on link click
        drawer.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', () => {
                drawer.classList.remove('open');
                btn.innerText = '☰';
            });
        });
    },

    initFAQ() {
        const faqItems = document.querySelectorAll('.faq-item');
        faqItems.forEach(item => {
            const question = item.querySelector('.faq-question');
            if (!question) return;
            question.addEventListener('click', () => {
                const isOpen = item.classList.contains('open');
                // Close all other items for clean accordion behavior
                faqItems.forEach(i => i.classList.remove('open'));
                if (!isOpen) {
                    item.classList.add('open');
                }
            });
        });
    },

    async loadAuthUser() {
        try {
            const res = await fetch('/api/me');
            if (res.ok) {
                const data = await res.json();
                this.user = data.user;
                this.renderNavUser();
            }
        } catch (e) {
            console.warn('[App] Could not load user session:', e);
        }
    },

    renderNavUser() {
        const userNav = document.getElementById('userNav');
        const mobileUserNav = document.getElementById('mobileUserNav');

        if (userNav) {
            if (this.user) {
                const avatarUrl = this.user.avatar 
                    ? `https://cdn.discordapp.com/avatars/${this.user.id}/${this.user.avatar}.png?size=64`
                    : 'https://cdn.discordapp.com/embed/avatars/0.png';
                const displayName = this.escape(this.user.globalName || this.user.username);

                userNav.innerHTML = `
                    <div class="user-nav-dropdown">
                        <button class="user-profile-btn" id="userDropdownToggle" type="button">
                            <img src="${avatarUrl}" alt="Avatar" style="width:26px; height:26px; border-radius:50%;" />
                            <span style="font-weight:600; font-size:0.9rem; color:#fff;">${displayName}</span>
                            <span style="font-size:0.75rem; color:var(--text-muted);">▼</span>
                        </button>
                        <div class="user-dropdown-menu" id="userDropdownMenu">
                            <a href="/dashboard" class="user-dropdown-item">📊 Dashboard</a>
                            <a href="/dashboard#tickets" class="user-dropdown-item">🎫 My Tickets</a>
                            <div style="height:1px; background:var(--border-subtle); margin:4px 0;"></div>
                            <a href="/auth/logout" class="user-dropdown-item" style="color:var(--accent-rose);">🚪 Logout</a>
                        </div>
                    </div>
                `;

                // Toggle dropdown menu
                const toggle = document.getElementById('userDropdownToggle');
                const menu = document.getElementById('userDropdownMenu');
                if (toggle && menu) {
                    toggle.addEventListener('click', (e) => {
                        e.stopPropagation();
                        menu.classList.toggle('show');
                    });
                    document.addEventListener('click', () => menu.classList.remove('show'));
                }
            } else {
                userNav.innerHTML = `
                    <a href="/auth/discord" class="btn btn-primary" style="padding:8px 18px; font-size:0.9rem;">
                        <span>Login with Discord</span>
                    </a>
                `;
            }
        }

        if (mobileUserNav) {
            if (this.user) {
                mobileUserNav.innerHTML = `
                    <div style="display:flex; flex-direction:column; gap:10px;">
                        <a href="/dashboard" class="btn btn-primary">📊 Dashboard (${this.escape(this.user.username)})</a>
                        <a href="/auth/logout" class="btn btn-secondary">🚪 Logout</a>
                    </div>
                `;
            } else {
                mobileUserNav.innerHTML = `
                    <a href="/auth/discord" class="btn btn-primary" style="width:100%;">
                        <span>Login with Discord</span>
                    </a>
                `;
            }
        }
    },

    async initTeamSection() {
        const teamGrid = document.getElementById('teamGrid');
        if (!teamGrid) return;

        try {
            const res = await fetch('/api/team');
            if (res.ok) {
                const data = await res.json();
                if (data.team && data.team.length > 0) {
                    teamGrid.innerHTML = data.team.map(m => {
                        const fallbackIdx = /^\d+$/.test(String(m.discordId)) ? Number(BigInt(m.discordId) % 5n) : 0;
                        const avatar = m.avatarUrl || `https://cdn.discordapp.com/embed/avatars/${fallbackIdx}.png`;
                        return `
                        <div class="team-card reveal-ready is-visible">
                            <div class="team-avatar-container">
                                <img src="${avatar}" alt="${this.escape(m.name)}" class="team-avatar" onerror="this.src='https://cdn.discordapp.com/embed/avatars/0.png'" />
                            </div>
                            <h3 class="team-name">${this.escape(m.name)}</h3>
                            <p style="color:var(--accent-pink); font-size:0.84rem; font-weight:600; margin-bottom:8px;">@${this.escape(m.username || m.name)} • <code>${this.escape(m.discordId)}</code></p>
                            <span class="badge ${m.role.includes('Founder') || m.role.includes('Developer') ? 'badge-core' : 'badge-contributor'}">${this.escape(m.role)}</span>
                            <p class="team-desc">${this.escape(m.description)}</p>
                            <div class="team-actions">
                                <a href="${m.discordUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-discord">
                                    Discord Profile ↗
                                </a>
                                ${m.githubUrl ? `
                                    <a href="${m.githubUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-github">
                                        GitHub ↗
                                    </a>
                                ` : ''}
                            </div>
                        </div>
                    `;
                    }).join('');
                }
            }
        } catch (e) {
            console.warn('[App] Could not load live team members, static cards active.');
        }
    },

    async initCommandBrowser() {
        const cmdGrid = document.getElementById('cmdGrid');
        const searchInput = document.getElementById('cmdSearchInput');
        const filterBar = document.getElementById('cmdFilterBar');
        if (!cmdGrid) return;

        try {
            const res = await fetch('/api/commands');
            if (res.ok) {
                const data = await res.json();
                this.commands = data.commands || [];
                this.categories = data.categories || ['All'];

                if (filterBar) {
                    filterBar.innerHTML = this.categories.map(cat => `
                        <button type="button" class="cmd-filter-pill ${cat === 'All' ? 'active' : ''}" data-cat="${cat}">
                            ${cat}
                        </button>
                    `).join('');

                    filterBar.querySelectorAll('.cmd-filter-pill').forEach(btn => {
                        btn.addEventListener('click', () => {
                            filterBar.querySelectorAll('.cmd-filter-pill').forEach(b => b.classList.remove('active'));
                            btn.classList.add('active');
                            this.activeCategory = btn.getAttribute('data-cat');
                            this.renderFilteredCommands();
                        });
                    });
                }

                if (searchInput) {
                    searchInput.addEventListener('input', (e) => {
                        this.searchQuery = e.target.value.toLowerCase().trim();
                        this.renderFilteredCommands();
                    });
                }

                this.renderFilteredCommands();
            }
        } catch (e) {
            console.warn('[App] Could not load commands:', e);
        }
    },

    renderFilteredCommands() {
        const cmdGrid = document.getElementById('cmdGrid');
        const countIndicator = document.getElementById('cmdCountIndicator');
        if (!cmdGrid) return;

        const filtered = this.commands.filter(cmd => {
            const matchesCat = this.activeCategory === 'All' || cmd.category === this.activeCategory;
            const matchesQuery = !this.searchQuery ||
                cmd.name.toLowerCase().includes(this.searchQuery) ||
                cmd.description.toLowerCase().includes(this.searchQuery) ||
                (cmd.alias && cmd.alias.toLowerCase().includes(this.searchQuery)) ||
                cmd.category.toLowerCase().includes(this.searchQuery);
            return matchesCat && matchesQuery;
        });

        if (countIndicator) {
            countIndicator.innerText = `Showing ${filtered.length} of ${this.commands.length} commands`;
        }

        if (filtered.length === 0) {
            cmdGrid.innerHTML = `
                <div class="card" style="grid-column: 1 / -1; text-align: center; padding: 48px 24px;">
                    <span style="font-size: 2.5rem;">🔍</span>
                    <h3 style="margin: 12px 0 6px;">No commands found</h3>
                    <p style="color: var(--text-muted);">Try searching for something else or switch categories.</p>
                </div>
            `;
            return;
        }

        cmdGrid.innerHTML = filtered.map(cmd => `
            <div class="cmd-card">
                <div>
                    <div class="cmd-card-header">
                        <span class="cmd-card-name">${this.escape(cmd.name)}</span>
                        <div class="cmd-card-badges">
                            <span class="badge" style="background:rgba(255,255,255,0.06); color:var(--text-muted);">${this.escape(cmd.category)}</span>
                        </div>
                    </div>
                    <p class="cmd-card-desc">${this.escape(cmd.description)}</p>
                </div>
                <div class="cmd-card-meta">
                    <div class="cmd-meta-row">
                        <span>Usage</span>
                        <span class="cmd-meta-value" style="color:var(--accent-pink);">${this.escape(cmd.usage)}</span>
                    </div>
                    ${cmd.alias && cmd.alias !== 'None' ? `
                        <div class="cmd-meta-row">
                            <span>Aliases</span>
                            <span class="cmd-meta-value">${this.escape(cmd.alias)}</span>
                        </div>
                    ` : ''}
                    <div class="cmd-meta-row">
                        <span>Permission</span>
                        <span class="cmd-meta-value">${this.escape(cmd.permission || 'Everyone')}</span>
                    </div>
                </div>
            </div>
        `).join('');
    },

    async initStatusPage() {
        const servicesList = document.getElementById('servicesList');
        const botStatusBadge = document.getElementById('botStatusBadge');
        const botPingVal = document.getElementById('botPingVal');
        const botGuildsVal = document.getElementById('botGuildsVal');
        if (!servicesList) return;

        try {
            const res = await fetch('/api/status');
            if (res.ok) {
                const data = await res.json();
                if (botPingVal && data.bot?.ping) botPingVal.innerText = data.bot.ping;
                if (botGuildsVal && data.bot?.guilds !== undefined) botGuildsVal.innerText = data.bot.guilds;

                if (data.services && data.services.length > 0) {
                    servicesList.innerHTML = data.services.map(s => `
                        <div style="display:flex; justify-content:space-between; align-items:center; padding:14px 18px; background:rgba(0,0,0,0.25); border-radius:var(--radius-sm); border:1px solid var(--border-subtle);">
                            <div>
                                <span style="font-weight:600; color:#fff; display:block;">${this.escape(s.name)}</span>
                                <span style="font-size:0.8rem; color:var(--text-dim);">${this.escape(s.desc || '')}</span>
                            </div>
                            <span class="badge ${s.status === 'operational' ? 'badge-success' : 'badge-warning'}">
                                ● ${s.status === 'operational' ? 'Operational' : 'Degraded'}
                            </span>
                        </div>
                    `).join('');
                }
            }
        } catch (e) {
            console.warn('[App] Could not load live status:', e);
        }
    },

    async loadProducts() {
        try {
            const res = await fetch('/api/products');
            if (res.ok) {
                this.products = await res.json();
                this.renderPricingCards();
            }
        } catch (e) {
            console.warn('[App] Could not load products:', e);
        }
    },

    renderPricingCards() {
        const serverContainer = document.getElementById('serverPricingGrid');
        const userContainer = document.getElementById('userPricingGrid');
        if (!serverContainer && !userContainer) return;

        const serverProds = Object.values(this.products).filter(p => p.type === 'SERVER_PREMIUM' && p.active);
        const userProds = Object.values(this.products).filter(p => p.type === 'INDIVIDUAL_NOPREFIX' && p.active);

        if (serverContainer && serverProds.length > 0) {
            serverContainer.innerHTML = serverProds.map(p => `
                <div class="card pricing-card ${p.duration === '90d' ? 'featured' : ''}">
                    <div class="pricing-header">
                        ${p.duration === '90d' ? '<span class="badge badge-brand" style="margin-bottom:12px;">Most Popular</span>' : ''}
                        <h3>${this.escape(p.name)}</h3>
                        <div class="pricing-price">
                            <span class="pricing-currency">$</span>${p.price.toFixed(2)}
                            <span class="pricing-period">/${p.duration}</span>
                        </div>
                        <p style="color:var(--text-muted); font-size:0.9rem;">${this.escape(p.description)}</p>
                    </div>
                    <ul class="pricing-features">
                        <li class="active"><span class="check-icon">✓</span> 24/7 Persistent Voice Mode</li>
                        <li class="active"><span class="check-icon">✓</span> Custom Per-Guild Bot Branding</li>
                        <li class="active"><span class="check-icon">✓</span> Server Owner No-Prefix</li>
                        <li class="active"><span class="check-icon">✓</span> Highest Audio Quality Playback</li>
                        <li class="active"><span class="check-icon">✓</span> Advanced Queue & Priority Support</li>
                    </ul>
                    <a href="${this.supportServerUrl}" target="_blank" rel="noopener noreferrer" class="btn ${p.duration === '90d' ? 'btn-primary' : 'btn-secondary'}">
                        Get Premium on Support Server ↗
                    </a>
                </div>
            `).join('');
        }

        if (userContainer && userProds.length > 0) {
            userContainer.innerHTML = userProds.map(p => `
                <div class="card pricing-card ${p.duration === '30d' ? 'featured' : ''}">
                    <div class="pricing-header">
                        ${p.duration === '30d' ? '<span class="badge badge-brand" style="margin-bottom:12px;">Best Value</span>' : ''}
                        <h3>${this.escape(p.name)}</h3>
                        <div class="pricing-price">
                            <span class="pricing-currency">$</span>${p.price.toFixed(2)}
                            <span class="pricing-period">/${p.duration}</span>
                        </div>
                        <p style="color:var(--text-muted); font-size:0.9rem;">${this.escape(p.description)}</p>
                    </div>
                    <ul class="pricing-features">
                        <li class="active"><span class="check-icon">✓</span> Global Individual No-Prefix</li>
                        <li class="active"><span class="check-icon">✓</span> Works Across ALL Servers</li>
                        <li class="active"><span class="check-icon">✓</span> Tied to your Discord User ID</li>
                        <li class="active"><span class="check-icon">✓</span> Seamless Instant Playback</li>
                    </ul>
                    <a href="${this.supportServerUrl}" target="_blank" rel="noopener noreferrer" class="btn ${p.duration === '30d' ? 'btn-primary' : 'btn-secondary'}">
                        Get on Support Server ↗
                    </a>
                </div>
            `).join('');
        }
    },

    escape(str) {
        if (!str) return '';
        const div = document.createElement('div');
        div.innerText = String(str);
        return div.innerHTML;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    window.App.init();
});
