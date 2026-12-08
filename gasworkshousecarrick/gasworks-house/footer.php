<?php
/**
 * Site footer.
 *
 * @package gasworks-house
 */

$gwh_social = array_filter( array(
	'Instagram' => gwh_mod( 'instagram_url' ),
	'Facebook'  => gwh_mod( 'facebook_url' ),
	'TikTok'    => gwh_mod( 'tiktok_url' ),
) );
$gwh_email  = gwh_mod( 'contact_email' );
$gwh_phone  = gwh_mod( 'contact_phone' );
$gwh_wa     = gwh_whatsapp_url();
?>
<footer class="site-footer">
	<div class="wrap footer-grid">
		<div>
			<img class="footer-logo" src="<?php echo esc_url( gwh_brand_url( 'logo-light.webp' ) ); ?>" width="400" height="286" alt="<?php esc_attr_e( 'Gasworks House', 'gasworks-house' ); ?>" loading="lazy">
			<p class="muted"><?php esc_html_e( 'Boutique hen & stag stays in Carrick-on-Shannon.', 'gasworks-house' ); ?></p>
		</div>
		<div>
			<p class="footer-title"><?php esc_html_e( 'Get in touch', 'gasworks-house' ); ?></p>
			<ul class="footer-list">
				<?php if ( $gwh_email ) : ?>
					<li><a href="mailto:<?php echo esc_attr( antispambot( $gwh_email ) ); ?>"><?php echo esc_html( antispambot( $gwh_email ) ); ?></a></li>
				<?php endif; ?>
				<?php if ( $gwh_phone ) : ?>
					<li><a href="<?php echo esc_attr( gwh_tel_link( $gwh_phone ) ); ?>"><?php echo esc_html( $gwh_phone ); ?></a></li>
				<?php endif; ?>
				<?php if ( $gwh_wa ) : ?>
					<li><a class="footer-wa" href="<?php echo esc_url( $gwh_wa ); ?>" rel="noopener" target="_blank"><?php echo gwh_whatsapp_icon(); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'WhatsApp us', 'gasworks-house' ); ?></a></li>
				<?php endif; ?>
				<li><a href="<?php echo esc_url( gwh_section_url( 'book' ) ); ?>"><?php esc_html_e( 'Book direct', 'gasworks-house' ); ?></a></li>
			</ul>
		</div>
		<div>
			<p class="footer-title"><?php esc_html_e( 'Find us', 'gasworks-house' ); ?></p>
			<address class="footer-address">
				<?php echo implode( '<br>', array_map( 'esc_html', gwh_address_lines() ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
			</address>
			<a class="footer-maps" href="<?php echo esc_url( gwh_maps_url() ); ?>" target="_blank" rel="noopener"><?php esc_html_e( 'Open in Google Maps →', 'gasworks-house' ); ?></a>
		</div>
		<?php if ( $gwh_social ) : ?>
			<div>
				<p class="footer-title"><?php esc_html_e( 'Follow along', 'gasworks-house' ); ?></p>
				<ul class="footer-list">
					<?php foreach ( $gwh_social as $gwh_label => $gwh_url ) : ?>
						<li><a href="<?php echo esc_url( $gwh_url ); ?>" rel="noopener" target="_blank"><?php echo esc_html( $gwh_label ); ?></a></li>
					<?php endforeach; ?>
				</ul>
			</div>
		<?php endif; ?>
	</div>
	<div class="wrap footer-base muted">
		<span>&copy; <?php echo esc_html( gmdate( 'Y' ) ); ?> <?php echo esc_html( get_bloginfo( 'name' ) ); ?></span>
		<?php
		// Policy pages and anything else in Appearance → Menus → Footer links (drafts stay hidden).
		if ( has_nav_menu( 'footer' ) ) {
			wp_nav_menu( array( 'theme_location' => 'footer', 'container' => false, 'menu_class' => 'footer-links', 'depth' => 1, 'fallback_cb' => false ) );
		}
		?>
		<span><?php echo esc_html( implode( ' · ', array_slice( gwh_address_lines(), 1 ) ) ); ?></span>
	</div>
</footer>

<?php if ( ! is_page_template( 'page-templates/book.php' ) ) : ?>
	<div class="mobile-cta" data-mobile-cta>
		<a class="btn" href="<?php echo esc_url( gwh_section_url( 'book' ) ); ?>" data-plan-open><?php esc_html_e( 'Get my price in 60 seconds', 'gasworks-house' ); ?></a>
	</div>
<?php endif; ?>

<?php if ( $gwh_wa ) : ?>
	<a class="wa-float" href="<?php echo esc_url( $gwh_wa ); ?>" target="_blank" rel="noopener" aria-label="<?php esc_attr_e( 'Message us on WhatsApp', 'gasworks-house' ); ?>"><?php echo gwh_whatsapp_icon(); // phpcs:ignore WordPress.Security.EscapeOutput ?></a>
<?php endif; ?>

<?php wp_footer(); ?>
</body>
</html>
