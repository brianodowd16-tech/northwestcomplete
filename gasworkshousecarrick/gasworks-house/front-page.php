<?php
/**
 * Homepage, ordered to sell: hero (price + CTA) → photos → proof → house → objections → booking.
 * The parties and Carrick sections live on their own pages.
 *
 * @package gasworks-house
 */

get_header();
?>

<main id="main">
	<?php
	foreach ( array( 'hero', 'tour', 'reviews', 'house', 'faq', 'book' ) as $gwh_section ) {
		get_template_part( 'template-parts/section', $gwh_section );
	}
	?>
</main>

<?php
get_footer();
