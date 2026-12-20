<script lang="ts">
	import BoldText from './BoldText.svelte';

	const MESSAGE =
		'/// REMIXED HAS ENDED /// THANK YOU FOR SHIPPING WITH US /// PROJECTS AND THE SHOP ARE NOW CLOSED ';
</script>

<div role="status" aria-label="Remixed has ended. Projects and the shop are now closed.">
	<div class="pointer-events-none fixed top-0 left-1/2 z-60 w-[calc(100vw+8rem)] -translate-x-1/2">
		<div class="flex h-20 items-center overflow-hidden bg-text" aria-hidden="true">
			<div class="strip-marquee">
				<div class="strip-marquee__segment">
					<BoldText class="font-daydream text-2xl md:text-4xl" stroke="2">{MESSAGE}</BoldText>
				</div>
				<div class="strip-marquee__segment">
					<BoldText class="font-daydream text-2xl md:text-4xl" stroke="2">{MESSAGE}</BoldText>
				</div>
			</div>
		</div>
		<div
			class="h-3"
			style="background: repeating-linear-gradient(-70deg, #7dd9d9, #7dd9d9 8px, #4ab5d0 8px, #4ab5d0 18px);"
		></div>
	</div>
</div>
