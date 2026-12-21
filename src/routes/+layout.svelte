<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import EndedBanner from '#lib/EndedBanner.svelte';
	import PageHeader from '#lib/PageHeader.svelte';
	import ProfileCard from '#lib/ProfileCard.svelte';
	import Sidebar from '#lib/Sidebar.svelte';
	import { onMount } from 'svelte';
	import './layout.css';

	let { children, data } = $props();

	const TITLE_SUFFIX = ' - Remixed';

	function applyTitleSuffix() {
		if (!document.title || document.title.endsWith(TITLE_SUFFIX)) return;
		document.title = `${document.title}${TITLE_SUFFIX}`;
	}

	onMount(() => {
		applyTitleSuffix();

		const titleElement = document.head.querySelector('title');
		if (!titleElement) return;

		const observer = new MutationObserver(() => {
			applyTitleSuffix();
		});

		observer.observe(titleElement, { childList: true, characterData: true, subtree: true });
		return () => observer.disconnect();
	});

	afterNavigate(({ shallow, type }) => {
		if (shallow && type === 'goto') return;

		applyTitleSuffix();
	});
</script>

<svelte:head>
	<link rel="icon" href="/favicon.ico" />
</svelte:head>
{#if page.url.pathname.startsWith('/admin')}
	{@render children()}
{:else}
	<EndedBanner />

	<!-- Most pages position their headers absolutely, so we need a positioned wrapper to move
	     them out from under the banner. The offset is the banner's height (h-20 + h-3). -->
	<div class="relative mt-23">
		{@render children()}
	</div>
{/if}
