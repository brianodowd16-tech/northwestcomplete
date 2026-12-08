<?php
/**
 * Booking admin: Bookings list with Confirm / Decline, booking editor, and Bookings → Settings.
 *
 * @package gasworks-house
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/* ---------- Bookings list ---------- */

function gwh_booking_columns() {
	return array(
		'cb'           => '<input type="checkbox">',
		'title'        => __( 'Booking', 'gasworks-house' ),
		'gwh_dates'    => __( 'Dates', 'gasworks-house' ),
		'gwh_guests'   => __( 'Guests', 'gasworks-house' ),
		'gwh_status'   => __( 'Status', 'gasworks-house' ),
		'gwh_total'    => __( 'Total', 'gasworks-house' ),
		'gwh_contact'  => __( 'Contact', 'gasworks-house' ),
	);
}
add_filter( 'manage_gwh_booking_posts_columns', 'gwh_booking_columns' );

function gwh_booking_column( $column, $post_id ) {
	$b = gwh_booking( $post_id );
	switch ( $column ) {
		case 'gwh_dates':
			if ( gwh_is_date( $b['arrival'] ) && gwh_is_date( $b['departure'] ) ) {
				echo esc_html( gwh_nice_date( $b['arrival'] ) . ' → ' . gwh_nice_date( $b['departure'] ) );
				echo '<br><span class="description">' . esc_html( count( gwh_nights( $b['arrival'], $b['departure'] ) ) . ' nights' ) . '</span>';
			}
			break;
		case 'gwh_guests':
			echo esc_html( $b['guests'] );
			break;
		case 'gwh_status':
			$labels = gwh_booking_statuses();
			$status = isset( $labels[ $b['status'] ] ) ? $b['status'] : 'pending';
			printf( '<span class="gwh-pill gwh-%1$s">%2$s</span>', esc_attr( $status ), esc_html( $labels[ $status ] ) );
			if ( 'pending' === $status && $b['created'] ) {
				$left = (int) $b['created'] + absint( gwh_bset( 'hold_days' ) ) * DAY_IN_SECONDS - time();
				/* translators: %s: time left */
				echo '<br><span class="description">' . esc_html( $left > 0 ? sprintf( __( 'Hold ends in %s', 'gasworks-house' ), human_time_diff( time(), time() + $left ) ) : __( 'Hold ended', 'gasworks-house' ) ) . '</span>';
			}
			break;
		case 'gwh_total':
			echo (float) $b['total'] > 0 ? esc_html( gwh_money( $b['total'] ) ) : '–';
			foreach ( gwh_payment_lines( $b ) as $line ) {
				echo '<br><span class="description">' . esc_html( $line ) . '</span>';
			}
			break;
		case 'gwh_contact':
			if ( $b['email'] ) {
				echo '<a href="mailto:' . esc_attr( $b['email'] ) . '">' . esc_html( $b['email'] ) . '</a><br>';
			}
			echo esc_html( $b['phone'] );
			break;
	}
}
add_action( 'manage_gwh_booking_posts_custom_column', 'gwh_booking_column', 10, 2 );

/**
 * Upcoming stays first.
 */
function gwh_booking_list_order( $query ) {
	if ( is_admin() && $query->is_main_query() && 'gwh_booking' === $query->get( 'post_type' ) && ! $query->get( 'orderby' ) ) {
		$query->set( 'meta_key', '_gwh_arrival' );
		$query->set( 'orderby', 'meta_value' );
		$query->set( 'order', 'DESC' );
	}
}
add_action( 'pre_get_posts', 'gwh_booking_list_order' );

function gwh_action_url( $action, $post_id ) {
	return wp_nonce_url( admin_url( 'admin-post.php?action=gwh_' . $action . '&post=' . $post_id ), 'gwh_' . $action . '_' . $post_id );
}

function gwh_booking_row_actions( $actions, $post ) {
	if ( 'gwh_booking' !== $post->post_type ) {
		return $actions;
	}
	$status = get_post_meta( $post->ID, '_gwh_status', true );
	$new    = array();
	if ( in_array( $status, array( 'pending', 'expired' ), true ) ) {
		$new['gwh_confirm'] = '<a href="' . esc_url( gwh_action_url( 'confirm', $post->ID ) ) . '"><strong>' . esc_html__( 'Confirm & email guest', 'gasworks-house' ) . '</strong></a>';
		$new['gwh_decline'] = '<a href="' . esc_url( gwh_action_url( 'decline', $post->ID ) ) . '" onclick="return confirm(\'Decline this request and email the guest?\')">' . esc_html__( 'Decline', 'gasworks-house' ) . '</a>';
	}
	unset( $actions['inline hide-if-no-js'] );
	return $new + $actions;
}
add_filter( 'post_row_actions', 'gwh_booking_row_actions', 10, 2 );

function gwh_handle_status_action( $action ) {
	$post_id = isset( $_GET['post'] ) ? absint( $_GET['post'] ) : 0;
	check_admin_referer( 'gwh_' . $action . '_' . $post_id );
	if ( ! $post_id || 'gwh_booking' !== get_post_type( $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
		wp_die( esc_html__( 'Sorry, you can\'t do that.', 'gasworks-house' ) );
	}

	$b      = gwh_booking( $post_id );
	$notice = '';

	if ( 'confirm' === $action ) {
		if ( ! gwh_is_available( $b['arrival'], $b['departure'], $post_id ) ) {
			$notice = 'conflict';
		} else {
			update_post_meta( $post_id, '_gwh_status', 'confirmed' );
			$b['status'] = 'confirmed';
			gwh_mail_guest(
				$b,
				'Your booking is confirmed',
				"Great news: your stay at " . get_bloginfo( 'name' ) . " is confirmed!\n\n"
					. gwh_booking_summary( $b )
					. "\n\n" . gwh_bset( 'payment_instructions' )
					. "\n\nWe'll send the address and check-in details before you arrive. Any questions, just reply to this email."
			);
			$notice = 'confirmed';
		}
	} else {
		update_post_meta( $post_id, '_gwh_status', 'declined' );
		gwh_mail_guest(
			$b,
			'About your booking request',
			"Thanks for your interest in " . get_bloginfo( 'name' ) . ". Unfortunately we can't accept your request for "
				. gwh_nice_date( $b['arrival'] ) . ' to ' . gwh_nice_date( $b['departure'] )
				. ".\n\nIf your dates are flexible, have a look at the calendar on our website or reply to this email and we'll help you find another weekend."
		);
		$notice = 'declined';
	}

	wp_safe_redirect( admin_url( 'edit.php?post_type=gwh_booking&gwh_notice=' . $notice ) );
	exit;
}
add_action( 'admin_post_gwh_confirm', function () {
	gwh_handle_status_action( 'confirm' );
} );
add_action( 'admin_post_gwh_decline', function () {
	gwh_handle_status_action( 'decline' );
} );

function gwh_booking_admin_notices() {
	$screen = get_current_screen();
	if ( ! $screen || 'gwh_booking' !== $screen->post_type ) {
		return;
	}
	$notice   = isset( $_GET['gwh_notice'] ) ? sanitize_key( $_GET['gwh_notice'] ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
	$messages = array(
		'confirmed' => array( 'success', __( 'Booking confirmed. The guest has been emailed your payment instructions.', 'gasworks-house' ) ),
		'declined'  => array( 'info', __( 'Request declined and the guest has been emailed.', 'gasworks-house' ) ),
		'conflict'  => array( 'error', __( 'Not confirmed: those dates now clash with another booking (possibly from Airbnb). Check the calendar before confirming.', 'gasworks-house' ) ),
		'overlap'   => array( 'warning', __( 'Saved, but heads up: these dates overlap another booking or an Airbnb reservation.', 'gasworks-house' ) ),
		'paydone'   => array( 'success', __( 'Done. See the Payments section below for the result.', 'gasworks-house' ) ),
		/* translators: %s: gateway error */
		'payerr'    => array( 'error', sprintf( __( 'The payment provider said: %s', 'gasworks-house' ), isset( $_GET['gwh_err'] ) ? sanitize_text_field( wp_unslash( $_GET['gwh_err'] ) ) : '' ) ), // phpcs:ignore WordPress.Security.NonceVerification
	);
	if ( isset( $messages[ $notice ] ) ) {
		printf( '<div class="notice notice-%1$s is-dismissible"><p>%2$s</p></div>', esc_attr( $messages[ $notice ][0] ), esc_html( $messages[ $notice ][1] ) );
	}
	if ( ! gwh_bset( 'ical_import' ) ) {
		printf(
			'<div class="notice notice-warning"><p>%1$s <a href="%2$s">%3$s</a></p></div>',
			esc_html__( 'Your Airbnb calendar isn\'t connected yet, so Airbnb bookings won\'t block dates on your website.', 'gasworks-house' ),
			esc_url( admin_url( 'edit.php?post_type=gwh_booking&page=gwh-booking-settings' ) ),
			esc_html__( 'Connect it now', 'gasworks-house' )
		);
	}
}
add_action( 'admin_notices', 'gwh_booking_admin_notices' );

function gwh_booking_admin_css() {
	$screen = get_current_screen();
	if ( ! $screen || 'gwh_booking' !== $screen->post_type ) {
		return;
	}
	echo '<style>
		.gwh-pill{display:inline-block;padding:2px 10px;border-radius:99px;font-weight:600;background:#eee}
		.gwh-pending{background:#fff3cd;color:#7a5b00}.gwh-confirmed{background:#d1f5e4;color:#0b6b3f}
		.gwh-declined,.gwh-cancelled,.gwh-expired{background:#f1f1f1;color:#777}
		.gwh-fields th{width:170px}.gwh-fields input[type=text],.gwh-fields input[type=email],.gwh-fields textarea{width:100%;max-width:480px}
		.gwh-settings textarea{width:100%;max-width:640px}.gwh-code{display:block;padding:10px;background:#f6f7f7;border:1px solid #dcdcde;word-break:break-all;max-width:640px}
	</style>';
}
add_action( 'admin_head', 'gwh_booking_admin_css' );

/* ---------- Booking editor ---------- */

function gwh_booking_meta_box() {
	add_meta_box( 'gwh_booking_details', __( 'Booking details', 'gasworks-house' ), 'gwh_render_booking_box', 'gwh_booking', 'normal', 'high' );
}
add_action( 'add_meta_boxes', 'gwh_booking_meta_box' );

function gwh_render_booking_box( $post ) {
	$b = gwh_booking( $post->ID );
	if ( ! $b['status'] ) {
		$b['status'] = 'confirmed';
	}
	wp_nonce_field( 'gwh_save_booking', 'gwh_booking_nonce' );
	echo '<p class="description">' . esc_html__( 'Use this for phone or email bookings, or to block dates (e.g. for maintenance). Confirmed bookings and held requests block the dates on your website and on Airbnb.', 'gasworks-house' ) . '</p>';
	echo '<table class="form-table gwh-fields"><tbody>';

	$row = function ( $label, $html ) {
		echo '<tr><th scope="row">' . esc_html( $label ) . '</th><td>' . $html . '</td></tr>'; // phpcs:ignore WordPress.Security.EscapeOutput
	};
	$row( __( 'Arrival', 'gasworks-house' ), '<input type="date" name="gwh[arrival]" value="' . esc_attr( $b['arrival'] ) . '" required>' );
	$row( __( 'Departure', 'gasworks-house' ), '<input type="date" name="gwh[departure]" value="' . esc_attr( $b['departure'] ) . '" required>' );

	$options = '';
	foreach ( gwh_booking_statuses() as $value => $label ) {
		$options .= '<option value="' . esc_attr( $value ) . '"' . selected( $b['status'], $value, false ) . '>' . esc_html( $label ) . '</option>';
	}
	$row( __( 'Status', 'gasworks-house' ), '<select name="gwh[status]">' . $options . '</select>' );
	$row( __( 'Guests', 'gasworks-house' ), '<input type="number" min="0" name="gwh[guests]" value="' . esc_attr( $b['guests'] ) . '">' );
	$row( __( 'Total (€)', 'gasworks-house' ), '<input type="number" min="0" step="0.01" name="gwh[total]" value="' . esc_attr( $b['total'] ) . '">' );
	$row( __( 'Name', 'gasworks-house' ), '<input type="text" name="gwh[name]" value="' . esc_attr( $b['name'] ) . '">' );
	$row( __( 'Email', 'gasworks-house' ), '<input type="email" name="gwh[email]" value="' . esc_attr( $b['email'] ) . '">' );
	$row( __( 'Phone', 'gasworks-house' ), '<input type="text" name="gwh[phone]" value="' . esc_attr( $b['phone'] ) . '">' );
	$row( __( 'Occasion', 'gasworks-house' ), '<input type="text" name="gwh[party]" value="' . esc_attr( $b['party'] ) . '">' );
	$row( __( 'Message / notes', 'gasworks-house' ), '<textarea rows="5" name="gwh[message]">' . esc_textarea( $b['message'] ) . '</textarea>' );
	$row( __( 'Cruise', 'gasworks-house' ), '<input type="number" min="0" name="gwh[cruise_people]" value="' . esc_attr( $b['cruise_people'] ) . '" style="width:80px"> ' . esc_html__( 'people on', 'gasworks-house' ) . ' <input type="date" name="gwh[cruise_date]" value="' . esc_attr( $b['cruise_date'] ) . '">' );
	echo '</tbody></table>';

	if ( '' !== gwh_booking_gateway( $b ) || (float) $b['paid'] > 0 ) {
		echo '<h3>' . esc_html__( 'Payments', 'gasworks-house' ) . '</h3><ul>';
		foreach ( gwh_payment_lines( $b ) as $line ) {
			echo '<li>' . esc_html( $line ) . '</li>';
		}
		echo '</ul><p>';
		$auto_card = 'stripe' === gwh_booking_gateway( $b ) || gwh_mypos_token_charges();
		if ( (float) $b['balance'] > 0 && in_array( $b['balance_status'], array( 'scheduled', 'failed', 'processing', 'link_sent' ), true ) ) {
			echo '<a class="button" href="' . esc_url( gwh_action_url( 'charge_balance', $post->ID ) ) . '">' . esc_html( $auto_card ? __( 'Charge balance now', 'gasworks-house' ) : __( 'Email balance payment link now', 'gasworks-house' ) ) . '</a> ';
		}
		if ( 'held' === $b['hold_status'] ) {
			echo '<a class="button" href="' . esc_url( gwh_action_url( 'release', $post->ID ) ) . '">' . esc_html__( 'Release damage hold now', 'gasworks-house' ) . '</a></p>';
			echo '<p><label>' . esc_html__( 'Capture for damage (€):', 'gasworks-house' ) . ' <input type="number" min="1" step="0.01" max="' . esc_attr( gwh_pricing()['deposit'] ) . '" id="gwh-capture-amount" style="width:100px"></label> ';
			echo '<a class="button" href="' . esc_url( gwh_action_url( 'capture', $post->ID ) ) . '" onclick="var a=document.getElementById(\'gwh-capture-amount\').value;if(!a){alert(\'Enter an amount\');return false;}this.href+=\'&amount=\'+encodeURIComponent(a);return confirm(\'Charge €\'+a+\' from the guest\\\'s damage deposit?\');">' . esc_html__( 'Capture', 'gasworks-house' ) . '</a>';
		} elseif ( in_array( $b['hold_status'], array( '', 'failed', 'link_sent' ), true ) && '' !== gwh_booking_gateway( $b ) && gwh_pricing()['deposit'] > 0 && 'confirmed' === $b['status'] ) {
			echo '<a class="button" href="' . esc_url( gwh_action_url( 'hold', $post->ID ) ) . '">' . esc_html( $auto_card ? __( 'Place damage hold now', 'gasworks-house' ) : __( 'Email damage-hold link now', 'gasworks-house' ) ) . '</a>';
		}
		/* translators: %s: gateway name */
		echo '</p><p class="description">' . esc_html( sprintf( __( 'Refunds are done in your %s dashboard.', 'gasworks-house' ), gwh_gateway_name( gwh_booking_gateway( $b ) ) ) ) . '</p>';
	}

	if ( in_array( $b['status'], array( 'pending', 'expired' ), true ) && $b['email'] ) {
		echo '<p><a class="button button-primary" href="' . esc_url( gwh_action_url( 'confirm', $post->ID ) ) . '">' . esc_html__( 'Confirm & email guest', 'gasworks-house' ) . '</a> ';
		echo '<a class="button" href="' . esc_url( gwh_action_url( 'decline', $post->ID ) ) . '">' . esc_html__( 'Decline & email guest', 'gasworks-house' ) . '</a></p>';
	}
}

function gwh_save_booking( $post_id, $post ) {
	if ( ! isset( $_POST['gwh_booking_nonce'] ) || ! wp_verify_nonce( sanitize_text_field( wp_unslash( $_POST['gwh_booking_nonce'] ) ), 'gwh_save_booking' ) ) {
		return;
	}
	if ( ( defined( 'DOING_AUTOSAVE' ) && DOING_AUTOSAVE ) || ! current_user_can( 'edit_post', $post_id ) ) {
		return;
	}
	$in = isset( $_POST['gwh'] ) && is_array( $_POST['gwh'] ) ? wp_unslash( $_POST['gwh'] ) : array(); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput

	$data = array(
		'arrival'   => gwh_is_date( $in['arrival'] ?? '' ) ? $in['arrival'] : '',
		'departure' => gwh_is_date( $in['departure'] ?? '' ) ? $in['departure'] : '',
		'status'    => array_key_exists( $in['status'] ?? '', gwh_booking_statuses() ) ? $in['status'] : 'confirmed',
		'guests'    => absint( $in['guests'] ?? 0 ),
		'total'     => max( 0, (float) ( $in['total'] ?? 0 ) ),
		'name'      => sanitize_text_field( $in['name'] ?? '' ),
		'email'     => sanitize_email( $in['email'] ?? '' ),
		'phone'     => sanitize_text_field( $in['phone'] ?? '' ),
		'party'     => sanitize_text_field( $in['party'] ?? '' ),
		'message'   => sanitize_textarea_field( $in['message'] ?? '' ),
		'cruise_people' => absint( $in['cruise_people'] ?? 0 ),
		'cruise_date'   => gwh_is_date( $in['cruise_date'] ?? '' ) ? $in['cruise_date'] : '',
	);
	if ( $data['arrival'] && $data['departure'] && $data['departure'] <= $data['arrival'] ) {
		$data['departure'] = '';
	}
	foreach ( $data as $k => $v ) {
		update_post_meta( $post_id, '_gwh_' . $k, $v );
	}
	if ( ! get_post_meta( $post_id, '_gwh_created', true ) ) {
		update_post_meta( $post_id, '_gwh_created', time() );
	}

	// Give untitled bookings a readable title.
	if ( '' === trim( $post->post_title ) || __( 'Auto Draft' ) === $post->post_title ) {
		remove_action( 'save_post_gwh_booking', 'gwh_save_booking', 10 );
		wp_update_post( array(
			'ID'         => $post_id,
			'post_title' => trim( ( $data['name'] ? $data['name'] : __( 'Blocked dates', 'gasworks-house' ) ) . ' (' . $data['arrival'] . ' → ' . $data['departure'] . ')' ),
		) );
		add_action( 'save_post_gwh_booking', 'gwh_save_booking', 10, 2 );
	}

	if ( $data['arrival'] && $data['departure'] && in_array( $data['status'], GWH_BLOCKING_STATUSES, true ) && ! gwh_is_available( $data['arrival'], $data['departure'], $post_id ) ) {
		add_filter( 'redirect_post_location', function ( $location ) {
			return add_query_arg( 'gwh_notice', 'overlap', $location );
		} );
	}
}
add_action( 'save_post_gwh_booking', 'gwh_save_booking', 10, 2 );

/* ---------- Settings ---------- */

function gwh_booking_settings_menu() {
	add_submenu_page( 'edit.php?post_type=gwh_booking', __( 'Booking settings', 'gasworks-house' ), __( 'Settings & Airbnb sync', 'gasworks-house' ), 'manage_options', 'gwh-booking-settings', 'gwh_render_booking_settings' );
}
add_action( 'admin_menu', 'gwh_booking_settings_menu' );

function gwh_register_booking_settings() {
	register_setting( 'gwh_booking', 'gwh_booking', array( 'sanitize_callback' => 'gwh_sanitize_booking_settings' ) );
}
add_action( 'admin_init', 'gwh_register_booking_settings' );

function gwh_sanitize_booking_settings( $in ) {
	$in  = is_array( $in ) ? $in : array();
	$out = array();
	$urls = array();
	foreach ( preg_split( '/\s+/', (string) ( $in['ical_import'] ?? '' ) ) as $url ) {
		$url = esc_url_raw( trim( $url ), array( 'https', 'http' ) );
		if ( $url ) {
			$urls[] = $url;
		}
	}
	$out['ical_import'] = implode( "\n", $urls );
	foreach ( array( 'weekday_rate', 'weekend_rate', 'weekday_extra', 'weekend_extra', 'cleaning_fee', 'damage_deposit' ) as $k ) {
		$out[ $k ] = '' === trim( (string) ( $in[ $k ] ?? '' ) ) ? '' : (string) max( 0, (float) $in[ $k ] );
	}
	$out['base_guests']          = (string) max( 1, absint( $in['base_guests'] ?? 12 ) );
	$out['min_nights']           = (string) max( 1, absint( $in['min_nights'] ?? 1 ) );
	$out['hold_days']            = (string) max( 1, absint( $in['hold_days'] ?? 3 ) );
	$out['notify_email']         = sanitize_email( $in['notify_email'] ?? '' );
	$out['checkin_time']         = sanitize_text_field( $in['checkin_time'] ?? '' );
	$out['checkout_time']        = sanitize_text_field( $in['checkout_time'] ?? '' );
	$out['payment_instructions'] = sanitize_textarea_field( $in['payment_instructions'] ?? '' );

	// Online payments. Secret fields are never echoed back, so a blank box keeps the saved value.
	$saved = get_option( 'gwh_booking', array() );
	foreach ( array( 'stripe_secret_key', 'stripe_webhook_secret' ) as $k ) {
		$value     = trim( sanitize_text_field( $in[ $k ] ?? '' ) );
		$out[ $k ] = ! empty( $in[ $k . '_remove' ] ) ? '' : ( '' !== $value ? $value : ( $saved[ $k ] ?? '' ) );
	}
	if ( $out['stripe_secret_key'] && ! preg_match( '/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/', $out['stripe_secret_key'] ) ) {
		add_settings_error( 'gwh_booking', 'gwh_key', __( 'That doesn\'t look like a Stripe secret key (it should start with sk_test_ or sk_live_). It wasn\'t saved.', 'gasworks-house' ) );
		$out['stripe_secret_key'] = $saved['stripe_secret_key'] ?? '';
	}
	if ( $out['stripe_webhook_secret'] && 0 !== strpos( $out['stripe_webhook_secret'], 'whsec_' ) ) {
		add_settings_error( 'gwh_booking', 'gwh_whsec', __( 'The webhook signing secret should start with whsec_. It wasn\'t saved.', 'gasworks-house' ) );
		$out['stripe_webhook_secret'] = $saved['stripe_webhook_secret'] ?? '';
	}
	$out['gateway']             = in_array( $in['gateway'] ?? '', array( 'auto', 'mypos', 'stripe', 'off' ), true ) ? $in['gateway'] : 'auto';
	$out['mypos_test']          = empty( $in['mypos_test'] ) ? '0' : '1';
	$out['mypos_token_charges'] = empty( $in['mypos_token_charges'] ) ? '0' : '1';
	$pack                       = preg_replace( '/\s+/', '', (string) ( $in['mypos_config_pack'] ?? '' ) );
	if ( ! empty( $in['mypos_config_pack_remove'] ) ) {
		$out['mypos_config_pack'] = '';
	} elseif ( '' === $pack ) {
		$out['mypos_config_pack'] = $saved['mypos_config_pack'] ?? '';
	} elseif ( gwh_mypos_parse_pack( $pack ) ) {
		$out['mypos_config_pack'] = $pack;
	} else {
		add_settings_error( 'gwh_booking', 'gwh_mypos', __( 'That myPOS configuration pack couldn\'t be read (it should be one long block of letters and numbers from your myPOS account). It wasn\'t saved.', 'gasworks-house' ) );
		$out['mypos_config_pack'] = $saved['mypos_config_pack'] ?? '';
	}
	foreach ( array( 'arrival_email', 'review_email', 'recover_email', 'owner_digest' ) as $k ) {
		$out[ $k ] = empty( $in[ $k ] ) ? '0' : '1';
	}
	$out['arrival_days']       = (string) max( 1, absint( $in['arrival_days'] ?? 3 ) );
	$out['arrival_info']       = sanitize_textarea_field( $in['arrival_info'] ?? '' );
	$out['review_url']         = esc_url_raw( $in['review_url'] ?? '' );
	$out['cleaner_email']      = sanitize_email( $in['cleaner_email'] ?? '' );
	$out['cruise_email']       = sanitize_email( $in['cruise_email'] ?? '' );
	$out['deposit_percent'] = (string) min( 100, max( 0, absint( $in['deposit_percent'] ?? 30 ) ) );
	$out['balance_days']    = (string) absint( $in['balance_days'] ?? 14 );

	// Cruise add-on.
	$out['cruise_enabled']     = empty( $in['cruise_enabled'] ) ? '0' : '1';
	$out['cruise_name']        = sanitize_text_field( $in['cruise_name'] ?? '' );
	$out['cruise_price']       = '' === trim( (string) ( $in['cruise_price'] ?? '' ) ) ? '' : (string) max( 0, (float) $in['cruise_price'] );
	$out['cruise_description'] = sanitize_textarea_field( $in['cruise_description'] ?? '' );
	return $out;
}

/**
 * Sync right after the settings are saved, and on "Sync now".
 */
add_action( 'update_option_gwh_booking', 'gwh_sync_calendars' );
add_action( 'add_option_gwh_booking', 'gwh_sync_calendars' );

function gwh_handle_sync_now() {
	check_admin_referer( 'gwh_sync_now' );
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'Sorry, you can\'t do that.', 'gasworks-house' ) );
	}
	gwh_sync_calendars();
	wp_safe_redirect( admin_url( 'edit.php?post_type=gwh_booking&page=gwh-booking-settings' ) );
	exit;
}
add_action( 'admin_post_gwh_sync_now', 'gwh_handle_sync_now' );

function gwh_render_booking_settings() {
	$sync = get_option( 'gwh_ical_sync', array() );
	$val  = function ( $key ) {
		$saved = get_option( 'gwh_booking', array() );
		return isset( $saved[ $key ] ) ? $saved[ $key ] : gwh_bset( $key );
	};
	?>
	<div class="wrap gwh-settings">
		<h1><?php esc_html_e( 'Booking settings & Airbnb sync', 'gasworks-house' ); ?></h1>
		<?php settings_errors( 'gwh_booking' ); ?>

		<h2><?php esc_html_e( '1. Airbnb → your website', 'gasworks-house' ); ?></h2>
		<p><?php esc_html_e( 'In Airbnb go to Calendar → Availability → Connect to another website (Sync calendars) → Export calendar, copy the link, and paste it below. Airbnb bookings will then block dates on your website. The site re-checks every hour and right before accepting a request.', 'gasworks-house' ); ?></p>

		<?php if ( ! empty( $sync['time'] ) ) : ?>
			<p>
				<strong><?php esc_html_e( 'Last sync:', 'gasworks-house' ); ?></strong>
				<?php echo esc_html( human_time_diff( (int) $sync['time'] ) . ' ago – ' . ( $sync['ok'] ? '✅ ' : '⚠️ failed: ' ) . $sync['message'] ); ?>
			</p>
		<?php endif; ?>
		<?php if ( gwh_bset( 'ical_import' ) ) : ?>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="gwh_sync_now">
				<?php wp_nonce_field( 'gwh_sync_now' ); ?>
				<?php submit_button( __( 'Sync now', 'gasworks-house' ), 'secondary', 'gwh-sync-now', false ); ?>
			</form>
		<?php endif; ?>

		<h2><?php esc_html_e( '2. Your website → Airbnb', 'gasworks-house' ); ?></h2>
		<p><?php esc_html_e( 'In Airbnb go to Calendar → Availability → Connect to another website (Sync calendars) → Import calendar, paste this link and name it "Website". Airbnb will then block dates booked on your website. Airbnb refreshes imported calendars every few hours.', 'gasworks-house' ); ?></p>
		<code class="gwh-code"><?php echo esc_html( gwh_ical_export_url() ); ?></code>

		<form method="post" action="options.php">
			<?php settings_fields( 'gwh_booking' ); ?>
			<table class="form-table" role="presentation"><tbody>
				<tr>
					<th scope="row"><label for="gwh-ical"><?php esc_html_e( 'Airbnb calendar link (export)', 'gasworks-house' ); ?></label></th>
					<td>
						<textarea id="gwh-ical" name="gwh_booking[ical_import]" rows="3" placeholder="https://www.airbnb.ie/calendar/ical/50016674.ics?s=..."><?php echo esc_textarea( $val( 'ical_import' ) ); ?></textarea>
						<p class="description"><?php esc_html_e( 'One link per line. You can add other sites (e.g. Booking.com) too.', 'gasworks-house' ); ?></p>
					</td>
				</tr>
			</tbody></table>

			<h2><?php esc_html_e( '3. Prices & rules', 'gasworks-house' ); ?></h2>
			<table class="form-table" role="presentation"><tbody>
				<?php
				$fields = array(
					'base_guests'    => array( __( 'Guests included in the base price', 'gasworks-house' ), '' ),
					'weekday_rate'   => array( __( 'Midweek night price (€)', 'gasworks-house' ), __( 'Sunday to Thursday nights, whole house, up to the included guests.', 'gasworks-house' ) ),
					'weekday_extra'  => array( __( 'Midweek extra guest (€ per person per night)', 'gasworks-house' ), '' ),
					'weekend_rate'   => array( __( 'Weekend night price (€)', 'gasworks-house' ), __( 'Friday and Saturday nights, whole house, up to the included guests.', 'gasworks-house' ) ),
					'weekend_extra'  => array( __( 'Weekend extra guest (€ per person per night)', 'gasworks-house' ), '' ),
					'cleaning_fee'   => array( __( 'Cleaning fee (€, once per stay)', 'gasworks-house' ), '' ),
					'damage_deposit' => array( __( 'Damage deposit pre-authorisation (€)', 'gasworks-house' ), __( 'A card hold, not a charge. Shown to guests but not added to the total. With online payments on, it is placed and released automatically.', 'gasworks-house' ) ),
					'min_nights'     => array( __( 'Minimum nights', 'gasworks-house' ), '' ),
					'hold_days'      => array( __( 'Hold requested dates for (days)', 'gasworks-house' ), __( 'Requests block the dates for this long. If you don\'t confirm in time they expire and the dates free up.', 'gasworks-house' ) ),
				);
				foreach ( $fields as $key => $f ) :
					?>
					<tr>
						<th scope="row"><label for="gwh-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $f[0] ); ?></label></th>
						<td>
							<input id="gwh-<?php echo esc_attr( $key ); ?>" type="number" min="0" step="<?php echo in_array( $key, array( 'min_nights', 'hold_days', 'base_guests' ), true ) ? '1' : '0.01'; ?>" name="gwh_booking[<?php echo esc_attr( $key ); ?>]" value="<?php echo esc_attr( $val( $key ) ); ?>" class="small-text" style="width:120px">
							<?php if ( $f[1] ) : ?><p class="description"><?php echo esc_html( $f[1] ); ?></p><?php endif; ?>
						</td>
					</tr>
				<?php endforeach; ?>
				<tr>
					<th scope="row"><?php esc_html_e( 'Check-in / check-out', 'gasworks-house' ); ?></th>
					<td>
						<input type="text" name="gwh_booking[checkin_time]" value="<?php echo esc_attr( $val( 'checkin_time' ) ); ?>" style="width:100px"> /
						<input type="text" name="gwh_booking[checkout_time]" value="<?php echo esc_attr( $val( 'checkout_time' ) ); ?>" style="width:100px">
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-notify"><?php esc_html_e( 'Send requests to', 'gasworks-house' ); ?></label></th>
					<td><input id="gwh-notify" type="email" name="gwh_booking[notify_email]" value="<?php echo esc_attr( $val( 'notify_email' ) ); ?>" class="regular-text" placeholder="<?php echo esc_attr( gwh_owner_email() ); ?>"></td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-pay"><?php esc_html_e( 'Payment instructions (requests only)', 'gasworks-house' ); ?></label></th>
					<td>
						<textarea id="gwh-pay" name="gwh_booking[payment_instructions]" rows="9"><?php echo esc_textarea( $val( 'payment_instructions' ) ); ?></textarea>
						<p class="description"><?php esc_html_e( 'Emailed to the guest when you confirm. Add your bank details or a payment link.', 'gasworks-house' ); ?></p>
					</td>
				</tr>
			</tbody></table>

			<h2 id="payments"><?php esc_html_e( '4. Online payments', 'gasworks-house' ); ?></h2>
			<?php
			$gw = gwh_gateway();
			if ( 'mypos' === $gw ) {
				$state = gwh_mypos_test_mode() ? '🧪 ' . __( 'myPOS test mode: no real money moves.', 'gasworks-house' ) : '✅ ' . __( 'myPOS live: guests pay real money.', 'gasworks-house' );
			} elseif ( 'stripe' === $gw ) {
				$state = gwh_stripe_test_mode() ? '🧪 ' . __( 'Stripe test mode: no real money moves.', 'gasworks-house' ) : '✅ ' . __( 'Stripe live: guests pay real money.', 'gasworks-house' );
			} else {
				$state = __( 'Payments are off, so guests send requests that you confirm by hand. Add your myPOS configuration pack below to switch on instant booking.', 'gasworks-house' );
			}
			?>
			<p><strong><?php echo esc_html( $state ); ?></strong></p>
			<table class="form-table" role="presentation"><tbody>
				<tr>
					<th scope="row"><label for="gwh-gateway"><?php esc_html_e( 'Take payments with', 'gasworks-house' ); ?></label></th>
					<td><select id="gwh-gateway" name="gwh_booking[gateway]">
						<?php
						foreach ( array(
							'auto'   => __( 'Automatic (myPOS if set up, otherwise Stripe)', 'gasworks-house' ),
							'mypos'  => 'myPOS',
							'stripe' => 'Stripe',
							'off'    => __( 'Off: requests only', 'gasworks-house' ),
						) as $k => $label ) {
							echo '<option value="' . esc_attr( $k ) . '"' . selected( $val( 'gateway' ), $k, false ) . '>' . esc_html( $label ) . '</option>';
						}
						?>
					</select></td>
				</tr>
			</tbody></table>

			<h3><?php esc_html_e( 'myPOS', 'gasworks-house' ); ?></h3>
			<ol>
				<li><?php esc_html_e( 'In your myPOS account go to Online → Online stores, open (or create) the store for gasworkshousecarrick.com and set its website to https://gasworkshousecarrick.com.', 'gasworks-house' ); ?></li>
				<li><?php esc_html_e( 'Open the store\'s keys / integration page and generate the Configuration pack. Paste it below (or, safer, put it in wp-config.php as GWH_MYPOS_CONFIG_PACK). Use a test store first with Test mode ticked.', 'gasworks-house' ); ?></li>
				<li><?php esc_html_e( 'If myPOS asks for a notification URL, give it this one. The site also sends it with every payment.', 'gasworks-house' ); ?></li>
			</ol>
			<code class="gwh-code"><?php echo esc_html( gwh_mypos_notify_url() ); ?></code>
			<table class="form-table" role="presentation"><tbody>
				<tr>
					<th scope="row"><label for="gwh-mypos_config_pack"><?php esc_html_e( 'Configuration pack', 'gasworks-house' ); ?></label></th>
					<td>
						<?php if ( defined( 'GWH_MYPOS_CONFIG_PACK' ) ) : ?>
							<p><?php echo esc_html( gwh_mypos_ready() ? __( 'Set in wp-config.php (GWH_MYPOS_CONFIG_PACK). ✅ Valid.', 'gasworks-house' ) : __( 'Set in wp-config.php (GWH_MYPOS_CONFIG_PACK), but it couldn\'t be read.', 'gasworks-house' ) ); ?></p>
						<?php else : ?>
							<textarea id="gwh-mypos_config_pack" name="gwh_booking[mypos_config_pack]" rows="3" autocomplete="off" spellcheck="false" placeholder="<?php echo esc_attr( gwh_mypos_ready() ? '✅ ' . sprintf( __( 'Saved for store %s. Leave blank to keep it.', 'gasworks-house' ), gwh_mypos_config()['sid'] ) : 'eyJzaWQiOi…' ); ?>"></textarea>
							<?php if ( gwh_mypos_pack() ) : ?>
								<label><input type="checkbox" name="gwh_booking[mypos_config_pack_remove]" value="1"> <?php esc_html_e( 'Remove', 'gasworks-house' ); ?></label>
							<?php endif; ?>
						<?php endif; ?>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Test mode', 'gasworks-house' ); ?></th>
					<td><label><input type="checkbox" name="gwh_booking[mypos_test]" value="1" <?php checked( '1', $val( 'mypos_test' ) ); ?>> <?php esc_html_e( 'Use the myPOS test checkout (untick when you switch to your live store\'s pack)', 'gasworks-house' ); ?></label></td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Automatic card charges', 'gasworks-house' ); ?></th>
					<td>
						<label><input type="checkbox" name="gwh_booking[mypos_token_charges]" value="1" <?php checked( '1', $val( 'mypos_token_charges' ) ); ?>> <?php esc_html_e( 'myPOS has enabled stored-card (token) payments on my store', 'gasworks-house' ); ?></label>
						<p class="description"><?php esc_html_e( 'Ask myPOS support to enable "card tokenisation / recurring payments (IPCIAPurchase and IPCIAPreAuthorization with card token)". Once on, the balance and the damage hold go on the saved card with nothing for the guest to do. Until then, the guest is emailed a secure myPOS link on the day each one is due.', 'gasworks-house' ); ?></p>
					</td>
				</tr>
			</tbody></table>

			<h3><?php esc_html_e( 'Stripe (alternative)', 'gasworks-house' ); ?></h3>
			<p><?php esc_html_e( 'In Stripe go to Developers → API keys and copy the Secret key. Use the test key (sk_test_…) first and make a test booking with card 4242 4242 4242 4242, then swap in the live key. Then go to Developers → Webhooks → Add endpoint, paste the URL below, and select these events: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.expired. Copy the endpoint\'s Signing secret (whsec_…) into the box below.', 'gasworks-house' ); ?></p>
			<code class="gwh-code"><?php echo esc_html( rest_url( 'gwh/v1/stripe-webhook' ) ); ?></code>
			<table class="form-table" role="presentation"><tbody>
				<?php
				foreach ( array(
					'stripe_secret_key'     => array( __( 'Stripe secret key', 'gasworks-house' ), 'GWH_STRIPE_SECRET_KEY', 'sk_test_…' ),
					'stripe_webhook_secret' => array( __( 'Webhook signing secret', 'gasworks-house' ), 'GWH_STRIPE_WEBHOOK_SECRET', 'whsec_…' ),
				) as $key => $f ) :
					$current = 'stripe_secret_key' === $key ? gwh_stripe_key() : gwh_stripe_webhook_secret();
					?>
					<tr>
						<th scope="row"><label for="gwh-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $f[0] ); ?></label></th>
						<td>
							<?php if ( defined( $f[1] ) ) : ?>
								<p><?php /* translators: %s: constant name */ echo esc_html( sprintf( __( 'Set in wp-config.php (%s).', 'gasworks-house' ), $f[1] ) ); ?></p>
							<?php else : ?>
								<input id="gwh-<?php echo esc_attr( $key ); ?>" type="password" autocomplete="off" name="gwh_booking[<?php echo esc_attr( $key ); ?>]" value="" class="regular-text" placeholder="<?php echo esc_attr( $current ? '•••• ' . substr( $current, -4 ) . ' ' . __( '(saved; leave blank to keep)', 'gasworks-house' ) : $f[2] ); ?>">
								<?php if ( $current ) : ?>
									<label><input type="checkbox" name="gwh_booking[<?php echo esc_attr( $key ); ?>_remove]" value="1"> <?php esc_html_e( 'Remove', 'gasworks-house' ); ?></label>
								<?php endif; ?>
							<?php endif; ?>
						</td>
					</tr>
				<?php endforeach; ?>
				<tr>
					<th scope="row"><label for="gwh-deposit_percent"><?php esc_html_e( 'Deposit at booking (%)', 'gasworks-house' ); ?></label></th>
					<td><input id="gwh-deposit_percent" type="number" min="0" max="100" name="gwh_booking[deposit_percent]" value="<?php echo esc_attr( $val( 'deposit_percent' ) ); ?>" style="width:120px">
						<p class="description"><?php esc_html_e( 'Use 100 to take full payment at booking.', 'gasworks-house' ); ?></p></td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-balance_days"><?php esc_html_e( 'Charge the balance (days before arrival)', 'gasworks-house' ); ?></label></th>
					<td><input id="gwh-balance_days" type="number" min="0" name="gwh_booking[balance_days]" value="<?php echo esc_attr( $val( 'balance_days' ) ); ?>" style="width:120px">
						<p class="description"><?php esc_html_e( 'The balance is charged to the saved card automatically. Guests booking later than this pay in full.', 'gasworks-house' ); ?></p></td>
				</tr>
			</tbody></table>
			<p class="description"><?php /* translators: 1: days before, 2: days after */ echo esc_html( sprintf( __( 'Damage deposit: the amount above is held on the saved card %1$d day before arrival and released automatically %2$d days after check-out. Capture some or all of it from the booking if there\'s damage.', 'gasworks-house' ), GWH_HOLD_DAYS_BEFORE, GWH_RELEASE_DAYS_AFTER ) ); ?></p>

			<h2><?php esc_html_e( '5. Cruise add-on', 'gasworks-house' ); ?></h2>
			<table class="form-table" role="presentation"><tbody>
				<tr>
					<th scope="row"><?php esc_html_e( 'Offer at booking', 'gasworks-house' ); ?></th>
					<td><label><input type="checkbox" name="gwh_booking[cruise_enabled]" value="1" <?php checked( (bool) gwh_bset( 'cruise_enabled' ) ); ?>> <?php esc_html_e( 'Show the cruise add-on on the booking form', 'gasworks-house' ); ?></label></td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-cruise_name"><?php esc_html_e( 'Name', 'gasworks-house' ); ?></label></th>
					<td><input id="gwh-cruise_name" type="text" name="gwh_booking[cruise_name]" value="<?php echo esc_attr( $val( 'cruise_name' ) ); ?>" class="regular-text"></td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-cruise_price"><?php esc_html_e( 'Price per person (€)', 'gasworks-house' ); ?></label></th>
					<td><input id="gwh-cruise_price" type="number" min="0" step="0.01" name="gwh_booking[cruise_price]" value="<?php echo esc_attr( $val( 'cruise_price' ) ); ?>" style="width:120px"></td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-cruise_description"><?php esc_html_e( 'Description', 'gasworks-house' ); ?></label></th>
					<td><textarea id="gwh-cruise_description" name="gwh_booking[cruise_description]" rows="3"><?php echo esc_textarea( $val( 'cruise_description' ) ); ?></textarea></td>
				</tr>
			</tbody></table>

			<h2><?php esc_html_e( '6. Automatic guest emails', 'gasworks-house' ); ?></h2>
			<?php $health = gwh_cron_health(); ?>
			<p><strong><?php
			if ( $health['healthy'] ) {
				/* translators: %s: time ago */
				echo esc_html( '✅ ' . sprintf( __( 'Automations ran %s ago.', 'gasworks-house' ), human_time_diff( $health['last'] ) ) );
			} else {
				echo esc_html( '⚠️ ' . __( 'Automations haven\'t run in the last few hours. Set up the Hostinger cron job described in the theme README so payments, syncing and emails run on time.', 'gasworks-house' ) );
			}
			?></strong></p>
			<table class="form-table" role="presentation"><tbody>
				<tr>
					<th scope="row"><?php esc_html_e( 'Arrival details', 'gasworks-house' ); ?></th>
					<td>
						<label><input type="checkbox" name="gwh_booking[arrival_email]" value="1" <?php checked( '1', $val( 'arrival_email' ) ); ?>> <?php esc_html_e( 'Email guests their arrival details', 'gasworks-house' ); ?></label>
						<input type="number" min="1" name="gwh_booking[arrival_days]" value="<?php echo esc_attr( $val( 'arrival_days' ) ); ?>" style="width:70px"> <?php esc_html_e( 'days before check-in (you get a copy too)', 'gasworks-house' ); ?>
						<textarea name="gwh_booking[arrival_info]" rows="8" style="margin-top:8px"><?php echo esc_textarea( $val( 'arrival_info' ) ); ?></textarea>
						<p class="description"><?php esc_html_e( 'Fill in the [bracketed] parts: parking, how to get in, Wi-Fi.', 'gasworks-house' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Thank you & review', 'gasworks-house' ); ?></th>
					<td>
						<label><input type="checkbox" name="gwh_booking[review_email]" value="1" <?php checked( '1', $val( 'review_email' ) ); ?>> <?php esc_html_e( 'Email a thank-you and review request the day after check-out', 'gasworks-house' ); ?></label>
						<p><input type="url" name="gwh_booking[review_url]" value="<?php echo esc_attr( $val( 'review_url' ) ); ?>" class="regular-text" placeholder="<?php echo esc_attr( gwh_mod( 'maps_listing_url' ) ); ?>"></p>
						<p class="description"><?php esc_html_e( 'Review link. Leave blank to use your Google Business Profile link. For a direct "write a review" link, open your profile on Google, click "Ask for reviews" and copy the link.', 'gasworks-house' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Also automatic', 'gasworks-house' ); ?></th>
					<td>
						<label><input type="checkbox" name="gwh_booking[owner_digest]" value="1" <?php checked( '1', $val( 'owner_digest' ) ); ?>> <?php esc_html_e( 'Email me a daily summary at 8am (arrivals, money outstanding, problems). Skipped on quiet days.', 'gasworks-house' ); ?></label><br>
						<label><input type="checkbox" name="gwh_booking[recover_email]" value="1" <?php checked( '1', $val( 'recover_email' ) ); ?>> <?php esc_html_e( 'Nudge guests who left the payment page, if their dates are still free (once)', 'gasworks-house' ); ?></label>
						<p class="description"><?php esc_html_e( 'Always on: payment reminders every 3 days (up to 3), an alert to you if money is still unpaid 2 days before arrival, damage holds released when a booking is cancelled, and an alert if the Airbnb calendar stops syncing.', 'gasworks-house' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-cleaner"><?php esc_html_e( 'Cleaner\'s email', 'gasworks-house' ); ?></label></th>
					<td><input id="gwh-cleaner" type="email" name="gwh_booking[cleaner_email]" value="<?php echo esc_attr( $val( 'cleaner_email' ) ); ?>" class="regular-text">
						<p class="description"><?php esc_html_e( 'Gets a notice 2 days before every check-out (website and Airbnb), with the next arrival and how many beds to make.', 'gasworks-house' ); ?></p></td>
				</tr>
				<tr>
					<th scope="row"><label for="gwh-cruise-email"><?php esc_html_e( 'Cruise operator\'s email', 'gasworks-house' ); ?></label></th>
					<td><input id="gwh-cruise-email" type="email" name="gwh_booking[cruise_email]" value="<?php echo esc_attr( $val( 'cruise_email' ) ); ?>" class="regular-text">
						<p class="description"><?php esc_html_e( 'When a group pays for a stay with the cruise, the booking request goes straight to the operator (you\'re copied in).', 'gasworks-house' ); ?></p></td>
				</tr>
			</tbody></table>
			<?php submit_button(); ?>
		</form>
	</div>
	<?php
}

/* ---------- Payment actions ---------- */

/**
 * Human-readable payment state for a booking.
 */
function gwh_payment_lines( $b ) {
	$lines = array();
	if ( (float) $b['paid'] > 0 ) {
		/* translators: %s: amount */
		$lines[] = sprintf( __( 'Paid %s', 'gasworks-house' ), gwh_money( $b['paid'] ) );
	}
	if ( (float) $b['balance'] > 0 ) {
		$labels = array(
			'scheduled'  => __( 'Balance %1$s due %2$s (auto-charge)', 'gasworks-house' ),
			'processing' => __( 'Balance %1$s being charged', 'gasworks-house' ),
			'failed'     => __( '⚠️ Balance %1$s failed; guest emailed a link', 'gasworks-house' ),
			'link_sent'  => __( 'Balance %1$s: payment link emailed to guest', 'gasworks-house' ),
			'paid'       => __( 'Balance %1$s paid', 'gasworks-house' ),
		);
		if ( isset( $labels[ $b['balance_status'] ] ) ) {
			$lines[] = sprintf( $labels[ $b['balance_status'] ], gwh_money( $b['balance'] ), $b['balance_date'] ? gwh_nice_date( $b['balance_date'] ) : '' );
		}
	}
	$deposit = gwh_money( gwh_pricing()['deposit'] );
	$holds   = array(
		'held'     => sprintf( __( 'Damage hold %s active', 'gasworks-house' ), $deposit ),
		'failed'   => __( '⚠️ Damage hold needs guest approval (emailed)', 'gasworks-house' ),
		'link_sent' => __( 'Damage hold: link emailed to guest', 'gasworks-house' ),
		'released' => __( 'Damage hold released', 'gasworks-house' ),
		'captured' => sprintf( __( 'Damage deposit: %s captured', 'gasworks-house' ), gwh_money( $b['hold_captured'] ) ),
	);
	if ( isset( $holds[ $b['hold_status'] ] ) ) {
		$lines[] = $holds[ $b['hold_status'] ];
	}
	if ( (int) $b['cruise_people'] > 0 ) {
		/* translators: 1: people, 2: date */
		$lines[] = sprintf( __( 'Cruise: %1$d people, %2$s', 'gasworks-house' ), $b['cruise_people'], gwh_is_date( $b['cruise_date'] ) ? gwh_nice_date( $b['cruise_date'] ) : '' );
	}
	return $lines;
}

function gwh_payment_action( $action ) {
	$post_id = isset( $_GET['post'] ) ? absint( $_GET['post'] ) : 0;
	check_admin_referer( 'gwh_' . $action . '_' . $post_id );
	if ( ! $post_id || 'gwh_booking' !== get_post_type( $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
		wp_die( esc_html__( 'Sorry, you can\'t do that.', 'gasworks-house' ) );
	}

	$result = null;
	switch ( $action ) {
		case 'charge_balance':
			update_post_meta( $post_id, '_gwh_balance_status', 'scheduled' );
			gwh_charge_balance( $post_id );
			break;
		case 'hold':
			delete_post_meta( $post_id, '_gwh_hold_status' );
			gwh_place_hold( $post_id );
			break;
		case 'release':
			$result = gwh_release_hold( $post_id );
			break;
		case 'capture':
			$amount = isset( $_GET['amount'] ) ? (float) $_GET['amount'] : 0;
			$result = $amount > 0 ? gwh_capture_hold( $post_id, $amount ) : new WP_Error( 'amount', 'Enter an amount' );
			break;
	}
	$msg = is_wp_error( $result ) ? 'payerr&gwh_err=' . rawurlencode( $result->get_error_message() ) : 'paydone';
	wp_safe_redirect( admin_url( 'post.php?action=edit&post=' . $post_id . '&gwh_notice=' . $msg ) );
	exit;
}
foreach ( array( 'charge_balance', 'hold', 'release', 'capture' ) as $gwh_pay_action ) {
	add_action( 'admin_post_gwh_' . $gwh_pay_action, function () use ( $gwh_pay_action ) {
		gwh_payment_action( $gwh_pay_action );
	} );
}
