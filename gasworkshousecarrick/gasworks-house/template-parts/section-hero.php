<?php
/**
 * Hero: main photo, headline, key facts.
 *
 * @package gasworks-house
 */

$gwh_hero_url = gwh_hero_url();
$gwh_facts    = array_filter( array(
	__( 'Sleeps up to', 'gasworks-house' ) => gwh_mod( 'sleeps' ),
	__( 'Bedrooms', 'gasworks-house' )     => gwh_mod( 'bedrooms' ),
	__( 'Bathrooms', 'gasworks-house' )    => gwh_mod( 'bathrooms' ),
	__( 'Min. nights', 'gasworks-house' )  => gwh_bset( 'min_nights' ),
) );
?>
<section class="hero<?php echo $gwh_hero_url ? ' has-image' : ''; ?>"<?php echo $gwh_hero_url ? ' style="' . esc_attr( gwh_hero_style() ) . '"' : ''; ?>>
	<div class="wrap hero-inner">
		<p class="eyebrow"><?php echo esc_html( gwh_mod( 'hero_eyebrow' ) ); ?></p>
		<h1 class="hero-title"><?php echo esc_html( gwh_mod( 'hero_heading' ) ); ?></h1>
		<p class="hero-text"><?php echo esc_html( gwh_mod( 'hero_text' ) ); ?></p>
		<?php $gwh_from = min( array_filter( array( gwh_pricing()['weekday'], gwh_pricing()['weekend'] ) ) ?: array( 0 ) ); ?>
		<div class="hero-actions">
			<a class="btn btn-lg" href="<?php echo esc_url( gwh_section_url( 'book' ) ); ?>"><?php esc_html_e( 'Check dates & price', 'gasworks-house' ); ?></a>
			<?php if ( gwh_whatsapp_url() ) : ?>
				<a class="btn btn-ghost btn-lg" href="<?php echo esc_url( gwh_whatsapp_url() ); ?>" target="_blank" rel="noopener"><?php echo gwh_whatsapp_icon(); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'WhatsApp us', 'gasworks-house' ); ?></a>
			<?php endif; ?>
		</div>
		<ul class="hero-trust">
			<?php if ( $gwh_from ) : ?>
				<?php /* translators: 1: price, 2: guests */ ?>
				<li><strong><?php echo esc_html( sprintf( __( 'From %1$s a night', 'gasworks-house' ), gwh_money( $gwh_from ) ) ); ?></strong> <?php echo esc_html( sprintf( __( 'for the whole house (up to %d)', 'gasworks-house' ), gwh_pricing()['baseGuests'] ) ); ?></li>
			<?php endif; ?>
			<li><?php esc_html_e( 'No booking fees when you book direct', 'gasworks-house' ); ?></li>
			<li><?php echo esc_html( gwh_payments_enabled()
				/* translators: %d: percent */
				? sprintf( __( 'Instant confirmation · %d%% secures it', 'gasworks-house' ), absint( gwh_bset( 'deposit_percent' ) ) )
				: __( 'Reply within 24 hours', 'gasworks-house' ) ); ?></li>
		</ul>
		<?php if ( $gwh_facts ) : ?>
			<dl class="facts">
				<?php foreach ( $gwh_facts as $gwh_label => $gwh_value ) : ?>
					<div class="fact"><dt><?php echo esc_html( $gwh_label ); ?></dt><dd><?php echo esc_html( $gwh_value ); ?></dd></div>
				<?php endforeach; ?>
			</dl>
		<?php endif; ?>
	</div>
</section>
