import { test, expect } from '@playwright/test';
test('watch action retains search and mobile page remains usable without configuration',async({page})=>{
 await page.route('**/api/availability?**',r=>r.fulfill({json:{slots:[],providers:[{venueId:'tennispuisto',status:'error'}]}}));
 await page.goto('/?venueIds=laajasalo,targa&duration=90');
 const link=page.getByRole('link',{name:/Luo hakuvahti tästä hausta/}); await expect(link).toHaveAttribute('href',/duration=90/);
 await expect(page.getByRole('link',{name:/Hakuvahdit/})).toBeVisible();
 await link.click(); await expect(page.getByRole('heading',{name:'Hakuvahdit',exact:true})).toBeVisible();
 await expect(page).toHaveURL(/venueIds=laajasalo%2Ctarga/);
 // Local builds may intentionally have no Telegram configuration.
 await expect(page.getByRole('button',{name:'Jatka Telegramilla'}).or(page.getByText('Telegram-kirjautumista ei ole vielä määritetty.',{exact:true}))).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('unauthenticated worker, webhook and watch access are rejected',async({request})=>{
 expect((await request.post('/api/watches/worker')).status()).toBe(401);
 expect((await request.get('/api/watches/worker/control')).status()).toBe(401);
 expect((await request.post('/api/watches/worker/control',{data:{paused:true}})).status()).toBe(401);
 expect((await request.post('/api/telegram/webhook',{data:{}})).status()).toBe(401);
 expect((await request.post('/api/watches/telegram',{data:{}})).status()).toBe(400);
 expect((await request.get('/api/watches')).status()).toBe(401);
});
